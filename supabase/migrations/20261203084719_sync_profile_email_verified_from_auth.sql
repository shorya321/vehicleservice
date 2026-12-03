-- profiles.email_verified was only set by our own /verify-email link
-- (verify_email_with_token). Supabase also confirms an email when a user
-- clicks a password-reset link, and older signup paths created users already
-- confirmed, so 3 users showed "Unverified" in the admin while their login was
-- confirmed. Supabase's confirmation is proof of ownership too, so mirror it.
--
-- link_guest_bookings() trusts email_verified to attach paid guest bookings to
-- a customer: that is still sound, because email_confirmed_at is only set by a
-- link the address owner clicked, or by an admin/service-role decision that
-- the app already records as verified.

create or replace function public.sync_profile_email_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    update public.profiles
       set email_verified = true,
           email_verified_at = coalesce(email_verified_at, new.email_confirmed_at)
     where id = new.id
       and email_verified is not true;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_profile_email_verified() from public, anon, authenticated;

create trigger on_auth_user_email_confirmed
  after update of email_confirmed_at on auth.users
  for each row execute function public.sync_profile_email_verified();

-- One-off: users Supabase already confirmed whose flag was never set.
update public.profiles p
   set email_verified = true,
       email_verified_at = coalesce(p.email_verified_at, u.email_confirmed_at)
  from auth.users u
 where u.id = p.id
   and u.email_confirmed_at is not null
   and p.email_verified is not true;
