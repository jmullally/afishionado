-- Admin tools for the app's owner: fix or remove tins and brands, merge duplicates, and act on
-- reports (remove a photo or note, delete a check-in, clear a display name, dismiss the report).
--
-- Admins are listed in public.admins. There is deliberately no way to add one through the API:
-- the owner adds themselves once in the Supabase SQL Editor, e.g.
--   insert into public.admins (user_id) select id from auth.users where email = 'you@example.com';
--
-- Admins see a check-in someone else owns only while it has a report against it, so moderating
-- doesn't open up everyone's private diary, and people may only report a check-in they can see.
-- Safe to run more than once. Run after 0007, in the Supabase SQL editor.

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

-- Belt and braces on top of RLS: the API roles may only read the table (RLS still limits that to
-- your own row). Nothing but the SQL Editor can add, change or remove an admin.
revoke all on public.admins from anon, authenticated;
grant select on public.admins to authenticated;

-- A signed-in user can see whether they are an admin, and nothing else.
drop policy if exists "people see whether they are an admin" on public.admins;
create policy "people see whether they are an admin"
  on public.admins for select to authenticated using (user_id = auth.uid());

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Tins and brands --------------------------------------------------------------------------------

-- A hidden tin stays readable to anyone with a check-in of it they can see (their own, or a friend's
-- shared one) or with it on their wishlist, so hiding a tin never breaks someone's diary. It still
-- drops out of catalog search, which only lists approved tins.
drop policy if exists "people read tins in check-ins they can see" on public.products;
create policy "people read tins in check-ins they can see"
  on public.products for select to authenticated
  using (
    exists (select 1 from public.checkins c where c.product_id = products.id)
    or exists (select 1 from public.wishlist w where w.product_id = products.id and w.user_id = auth.uid())
  );

drop policy if exists "admins read every tin" on public.products;
create policy "admins read every tin"
  on public.products for select to authenticated using (public.is_admin());

drop policy if exists "admins edit tins" on public.products;
create policy "admins edit tins"
  on public.products for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Deleting a tin would cascade to everyone's check-ins of it, so only a tin nobody has checked in
-- can be deleted (product_stats counts every check-in, whoever can see it). Merge or hide others.
drop policy if exists "admins delete tins" on public.products;
create policy "admins delete tins"
  on public.products for delete to authenticated
  using (public.is_admin() and (select s.checkin_count from public.product_stats(id) s) = 0);

drop policy if exists "admins edit brands" on public.brands;
create policy "admins edit brands"
  on public.brands for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Likewise a brand only once it has no tins (deleting it would cascade to its tins).
drop policy if exists "admins delete brands" on public.brands;
create policy "admins delete brands"
  on public.brands for delete to authenticated
  using (public.is_admin() and not exists (select 1 from public.products p where p.brand_id = brands.id));

-- Deletes a tin only if nobody has checked it in, returning true; false (and nothing deleted) when
-- it has check-ins. The row lock makes a check-in added meanwhile wait, so it can't be lost to the
-- cascade between counting and deleting.
create or replace function public.admin_delete_product(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete tins' using errcode = '42501';
  end if;
  perform 1 from public.products where id = p_id for update;
  if not found then
    raise exception 'Tin not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.checkins where product_id = p_id) then
    return false;
  end if;
  delete from public.products where id = p_id;
  return true;
end;
$$;

revoke all on function public.admin_delete_product(uuid) from public, anon;
grant execute on function public.admin_delete_product(uuid) to authenticated;

-- Deletes a brand only if it has no tins (hidden ones included), returning true; false otherwise.
create or replace function public.admin_delete_brand(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete brands' using errcode = '42501';
  end if;
  perform 1 from public.brands where id = p_id for update;
  if not found then
    raise exception 'Brand not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.products where brand_id = p_id) then
    return false;
  end if;
  delete from public.brands where id = p_id;
  return true;
end;
$$;

revoke all on function public.admin_delete_brand(uuid) from public, anon;
grant execute on function public.admin_delete_brand(uuid) to authenticated;

-- Moves every check-in and wishlist entry from one tin to another, gives the kept tin the removed
-- tin's barcode and size if it has none, then deletes the removed tin. Nobody's diary loses a
-- check-in. Returns the number of check-ins moved.
--
-- Both tins are locked first: a check-in added to the removed tin while the merge runs would
-- otherwise be deleted with it (the foreign key check waits on the lock instead). The kept tin
-- must be shown ('approved'), or people's check-ins would point at a tin they cannot read.
create or replace function public.admin_merge_products(p_from uuid, p_into uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  moved integer;
  src public.products;
  dst public.products;
begin
  if not public.is_admin() then
    raise exception 'Only admins can merge tins' using errcode = '42501';
  end if;
  if p_from = p_into then
    raise exception 'A tin cannot be merged into itself' using errcode = '22023';
  end if;
  perform 1 from public.products where id in (p_from, p_into) order by id for update;
  select * into src from public.products where id = p_from;
  select * into dst from public.products where id = p_into;
  if src.id is null or dst.id is null then
    raise exception 'Tin not found' using errcode = 'P0002';
  end if;
  if dst.status <> 'approved' then
    raise exception 'Unhide the tin you are merging into first' using errcode = '22023';
  end if;

  update public.checkins set product_id = p_into where product_id = p_from;
  get diagnostics moved = row_count;

  insert into public.wishlist (user_id, product_id, created_at)
  select user_id, p_into, created_at from public.wishlist where product_id = p_from
  on conflict do nothing;

  -- Delete before copying the barcode across: barcodes are unique.
  delete from public.products where id = p_from;

  update public.products
     set barcode = coalesce(barcode, src.barcode),
         size_g = coalesce(size_g, src.size_g)
   where id = p_into;

  return moved;
end;
$$;

revoke all on function public.admin_merge_products(uuid, uuid) from public, anon;
grant execute on function public.admin_merge_products(uuid, uuid) to authenticated;

-- Moves every tin from one brand to another, then deletes the removed brand. Returns the number of
-- tins moved. Both brands are locked first, as above.
create or replace function public.admin_merge_brands(p_from uuid, p_into uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  moved integer;
begin
  if not public.is_admin() then
    raise exception 'Only admins can merge brands' using errcode = '42501';
  end if;
  if p_from = p_into then
    raise exception 'A brand cannot be merged into itself' using errcode = '22023';
  end if;
  perform 1 from public.brands where id in (p_from, p_into) order by id for update;
  if not exists (select 1 from public.brands where id = p_from)
     or not exists (select 1 from public.brands where id = p_into) then
    raise exception 'Brand not found' using errcode = 'P0002';
  end if;

  update public.products set brand_id = p_into where brand_id = p_from;
  get diagnostics moved = row_count;
  delete from public.brands where id = p_from;
  return moved;
end;
$$;

revoke all on function public.admin_merge_brands(uuid, uuid) from public, anon;
grant execute on function public.admin_merge_brands(uuid, uuid) to authenticated;

-- Reports ----------------------------------------------------------------------------------------

drop policy if exists "admins read reports" on public.reports;
create policy "admins read reports"
  on public.reports for select to authenticated using (public.is_admin());

drop policy if exists "admins dismiss reports" on public.reports;
create policy "admins dismiss reports"
  on public.reports for delete to authenticated using (public.is_admin());

-- A report is what lets an admin see a check-in, so people may report only a check-in they can
-- see themselves (their own, or a friend's shared one), and name its owner as the reported person.
-- Before, anyone who knew a check-in's id could report it, including a private one, which would
-- have shown someone's private diary entry to the admin. Reports about a person alone stay open.
drop policy if exists "reports are about a check-in the reporter can see" on public.reports;
create policy "reports are about a check-in the reporter can see"
  on public.reports as restrictive for insert to authenticated
  with check (
    reports.checkin_id is null
    or exists (
      select 1 from public.checkins c
      where c.id = reports.checkin_id
        and (reports.reported_user is null or reports.reported_user = c.user_id)
    )
  );

-- True when the check-in has a report against it. Security definer so check-in policies can ask
-- without depending on who may read reports.
create or replace function public.is_reported_checkin(p_checkin_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Answers only for admins, so nobody else can find out whether a check-in has been reported.
  select public.is_admin() and exists (select 1 from public.reports where checkin_id = p_checkin_id);
$$;

revoke all on function public.is_reported_checkin(uuid) from public, anon;
grant execute on function public.is_reported_checkin(uuid) to authenticated;

drop policy if exists "admins read reported checkins" on public.checkins;
create policy "admins read reported checkins"
  on public.checkins for select to authenticated
  using (public.is_admin() and public.is_reported_checkin(id));

drop policy if exists "admins edit reported checkins" on public.checkins;
create policy "admins edit reported checkins"
  on public.checkins for update to authenticated
  using (public.is_admin() and public.is_reported_checkin(id))
  with check (public.is_admin());

-- An admin editing someone else's check-in may only clear its note or its photo; everything else
-- (rating, tin, visibility, owner, the note's or photo's new value) stays as the owner left it.
-- Only checked for API callers (security definer functions such as admin_merge_products run as
-- the function owner and may move check-ins between tins).
create or replace function public.guard_admin_checkin_edit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and old.user_id is distinct from auth.uid() then
    if (new.note is not null and new.note is distinct from old.note)
       or (new.photo_path is not null and new.photo_path is distinct from old.photo_path)
       or (new.thumb_path is not null and new.thumb_path is distinct from old.thumb_path)
       or (to_jsonb(new) - array['note', 'photo_path', 'thumb_path'])
          is distinct from (to_jsonb(old) - array['note', 'photo_path', 'thumb_path']) then
      raise exception 'Admins can only remove the note or photo of someone else''s check-in'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists checkins_guard_admin_edit on public.checkins;
create trigger checkins_guard_admin_edit
  before update on public.checkins
  for each row execute function public.guard_admin_checkin_edit();

drop policy if exists "admins delete reported checkins" on public.checkins;
create policy "admins delete reported checkins"
  on public.checkins for delete to authenticated
  using (public.is_admin() and public.is_reported_checkin(id));

-- Photos on reported check-ins. (Admins can already read them: the "friends read photos" policy
-- checks the check-in is visible, and the policy above makes reported check-ins visible to admins.)
-- Delete the photo before clearing photo_path, or this can no longer find it.
drop policy if exists "admins delete photos on reported checkins" on storage.objects;
create policy "admins delete photos on reported checkins"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'checkin-photos'
    and public.is_admin()
    and exists (
      select 1 from public.checkins c
      where (c.photo_path = name or c.thumb_path = name)
        and (storage.foldername(name))[1] = c.user_id::text
        and public.is_reported_checkin(c.id)
    )
  );

-- Display names of reported people, so an offensive one can be cleared.
create or replace function public.admin_clear_display_name(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can clear display names' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reports where reported_user = p_user_id) then
    raise exception 'Only a reported person''s display name can be cleared';
  end if;
  update public.profiles set display_name = null where id = p_user_id;
end;
$$;

revoke all on function public.admin_clear_display_name(uuid) from public, anon;
grant execute on function public.admin_clear_display_name(uuid) to authenticated;

-- Toasts: only on your own check-ins or a friend's, so an admin can't toast (or read the toasts on)
-- a stranger's check-in they can see only because it was reported.
drop policy if exists "toasts on visible checkins are visible" on public.toasts;
create policy "toasts on visible checkins are visible"
  on public.toasts for select to authenticated
  using (exists (
    select 1 from public.checkins c
    where c.id = checkin_id and (c.user_id = auth.uid() or public.are_friends(auth.uid(), c.user_id))
  ));

drop policy if exists "people toast checkins they can see" on public.toasts;
create policy "people toast checkins they can see"
  on public.toasts for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from public.checkins c
    where c.id = checkin_id and (c.user_id = auth.uid() or public.are_friends(auth.uid(), c.user_id))
  ));
