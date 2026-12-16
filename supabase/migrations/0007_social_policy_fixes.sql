-- Closes three holes in the friends policies from 0004 (found by the database tests in
-- tests/database/; see docs/spec/database.md). Run after 0006, in the Supabase SQL editor.

-- 1. Accepting a request may only set its status and time. Before, the person accepting could
--    also rewrite `requester` and become friends with someone who never asked.
revoke update on public.friendships from authenticated;
grant update (status, accepted_at) on public.friendships to authenticated;

-- 2. "No requests across a block" read public.blocks under the caller's own RLS, which only shows
--    blocks the caller made, so a blocked person could still send requests to whoever blocked
--    them. Check blocks in both directions with a security definer helper instead.
create or replace function public.is_blocked(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.blocks
    where (blocker = a and blocked = b) or (blocker = b and blocked = a)
  );
$$;

revoke execute on function public.is_blocked(uuid, uuid) from public, anon;
grant execute on function public.is_blocked(uuid, uuid) to authenticated;

drop policy if exists "no requests across a block" on public.friendships;
create policy "no requests across a block"
  on public.friendships as restrictive for insert to authenticated
  with check (not public.is_blocked(requester, addressee));

-- 3. A friend may read a photo only when it sits in the folder of the person whose check-in it
--    is on. Before, anyone could put someone else's photo path on their own check-in and read it.
drop policy if exists "friends read photos on shared checkins" on storage.objects;
create policy "friends read photos on shared checkins"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'checkin-photos'
    and exists (
      select 1 from public.checkins c
      where (c.photo_path = name or c.thumb_path = name)
        and (storage.foldername(name))[1] = c.user_id::text
    )
  );
