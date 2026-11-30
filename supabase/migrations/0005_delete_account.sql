-- Lets a signed-in user delete their own account from inside the app (required by the App Store
-- and Google Play). Every table that references auth.users cascades or nulls on delete, so this
-- removes their check-ins, wishlist, friendships, toasts, blocks and reports with it. Tins they
-- added stay in the shared catalog with created_by cleared. Photos are removed through the
-- Storage API by the app first, because storage.objects can't be deleted with SQL.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
