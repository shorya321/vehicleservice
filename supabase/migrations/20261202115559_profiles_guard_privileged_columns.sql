-- Users may update their own profile row (RLS "Users can update own profile"),
-- but that policy has no column limit, so any signed-in user could set their own
-- role to 'admin'. Privileged columns may now change only through:
--   * service_role / postgres (server admin client, migrations),
--   * SECURITY DEFINER functions (approve_vendor_application,
--     verify_email_with_token), which run as their owner,
--   * a signed-in admin.
-- SECURITY INVOKER on purpose: current_user must be the caller's role.
create or replace function public.guard_profile_privileged_columns()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.role is distinct from old.role
          or new.status is distinct from old.status
          or new.email_verified is distinct from old.email_verified
          or new.email_verified_at is distinct from old.email_verified_at
          or new.two_factor_enabled is distinct from old.two_factor_enabled)
     and not public.is_admin(auth.uid())
  then
    raise exception 'Only an admin can change role, status or verification fields'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_profile_privileged_columns() from public, anon, authenticated;

drop trigger if exists guard_profile_privileged_columns on public.profiles;
create trigger guard_profile_privileged_columns
  before update on public.profiles
  for each row execute function public.guard_profile_privileged_columns();
