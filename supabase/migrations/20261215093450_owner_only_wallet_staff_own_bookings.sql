-- The portal shows staff only the bookings they created and keeps the wallet and saved cards
-- to the owner, but the database let any active member read all of it, and change or delete
-- the saved card, straight through the API. These rules now match the portal.
-- Admin, vendor and service_role access is not affected.
-- Booking add-ons and reschedule records look their booking up under the caller's own
-- access, so they follow the booking rule without a change of their own.
set local lock_timeout = '5s';

-- Returned the default card to anyone holding a business id, with no login. Nothing calls it.
revoke execute on function public.get_default_payment_method(uuid) from public, anon, authenticated;

alter policy "Business users view own transactions" on public.wallet_transactions
  using (
  business_account_id in (
    select bu.business_account_id from public.business_users bu
    where bu.auth_user_id = (select auth.uid()) and bu.is_active and bu.role = 'owner'
  )
  );

alter policy "payment_methods_select" on public.payment_methods
  using (
  business_account_id in (
    select bu.business_account_id from public.business_users bu
    where bu.auth_user_id = (select auth.uid()) and bu.is_active and bu.role = 'owner'
  )
  );

alter policy "payment_methods_insert" on public.payment_methods
  with check (
  business_account_id in (
    select bu.business_account_id from public.business_users bu
    where bu.auth_user_id = (select auth.uid()) and bu.is_active and bu.role = 'owner'
  )
  );

-- The saved card charge route records last_used_at through the owner's own session.
alter policy "payment_methods_update" on public.payment_methods
  using (
  business_account_id in (
    select bu.business_account_id from public.business_users bu
    where bu.auth_user_id = (select auth.uid()) and bu.is_active and bu.role = 'owner'
  )
  );

alter policy "payment_methods_delete" on public.payment_methods
  using (
  business_account_id in (
    select bu.business_account_id from public.business_users bu
    where bu.auth_user_id = (select auth.uid()) and bu.is_active and bu.role = 'owner'
  )
  );

alter policy "Business users view own bookings" on public.business_bookings
  using (
  exists (
    select 1 from public.business_users bu
    where bu.auth_user_id = (select auth.uid())
      and bu.business_account_id = business_bookings.business_account_id
      and bu.is_active
      and (bu.role = 'owner' or business_bookings.created_by_user_id = bu.id)
  )
  );

alter policy "Business users view own booking groups" on public.business_booking_groups
  using (
  exists (
    select 1 from public.business_users bu
    where bu.auth_user_id = (select auth.uid())
      and bu.business_account_id = business_booking_groups.business_account_id
      and bu.is_active
      and (bu.role = 'owner' or business_booking_groups.created_by_user_id = bu.id)
  )
  );

-- Guards the transaction search, export, totals, statement and card list functions, which
-- are all wallet data.
create or replace function public.can_access_business_account(p_business_account_id uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  SELECT
    coalesce(auth.role(), '') = 'service_role'
    OR (
      auth.uid() IS NOT NULL
      AND (
        EXISTS (
          SELECT 1 FROM public.business_users bu
          WHERE bu.auth_user_id = auth.uid()
            AND bu.business_account_id = p_business_account_id
            AND bu.is_active = true
            AND bu.role = 'owner'
        )
        OR public.is_admin(auth.uid())
      )
    );
$function$;
