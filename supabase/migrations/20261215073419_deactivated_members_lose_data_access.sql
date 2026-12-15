-- A deactivated business member keeps a working login and session, and these policies only
-- checked membership, so they could still read bookings, wallet transactions and the saved
-- card, and delete the card or logo files, straight through the database API.
-- Each policy is unchanged apart from the added is_active check. Members can still read
-- their own business_users row, which the login and proxy use to report a deactivation.
-- Admin, vendor and service_role access is not affected.
set local lock_timeout = '5s';

alter policy "Business users view own account" on public.business_accounts
  using (
  id in (
    select business_users.business_account_id from public.business_users
    where business_users.auth_user_id = auth.uid() and business_users.is_active
  )
  );

alter policy "Business users view own bookings" on public.business_bookings
  using (
  business_account_id in (
    select business_users.business_account_id from public.business_users
    where business_users.auth_user_id = auth.uid() and business_users.is_active
  )
  );

alter policy "Business users create bookings" on public.business_bookings
  with check (
  business_account_id in (
    select business_users.business_account_id from public.business_users
    where business_users.auth_user_id = auth.uid() and business_users.is_active
  )
  );

alter policy "Business users view own booking groups" on public.business_booking_groups
  using (
  business_account_id in (
    select business_users.business_account_id from public.business_users
    where business_users.auth_user_id = (select auth.uid()) and business_users.is_active
  )
  );

alter policy "Business users can view their booking addons" on public.business_booking_addons
  using (
  exists (
    select 1 from public.business_bookings bb
    join public.business_users bu on bu.business_account_id = bb.business_account_id
    where bb.id = business_booking_addons.business_booking_id and bu.auth_user_id = auth.uid() and bu.is_active
  )
  );

alter policy "Business users can view their booking modifications" on public.booking_datetime_modifications
  using (
  exists (
    select 1 from public.business_bookings bb
    join public.business_users bu on bu.business_account_id = bb.business_account_id
    where bb.id = booking_datetime_modifications.booking_id and bu.auth_user_id = auth.uid() and bu.is_active
  )
  );

alter policy "Business users can create booking modifications" on public.booking_datetime_modifications
  with check (
  exists (
    select 1 from public.business_bookings bb
    join public.business_users bu on bu.business_account_id = bb.business_account_id
    where bb.id = booking_datetime_modifications.booking_id and bu.auth_user_id = auth.uid() and bu.is_active
  ) and modified_by_user_id = auth.uid()
  );

alter policy "Business users view own transactions" on public.wallet_transactions
  using (
  business_account_id in (
    select business_users.business_account_id from public.business_users
    where business_users.auth_user_id = auth.uid() and business_users.is_active
  )
  );

alter policy "payment_methods_select" on public.payment_methods
  using (
  business_account_id in (
    select ba.id from public.business_accounts ba
    join public.business_users bu on bu.business_account_id = ba.id
    where bu.auth_user_id = auth.uid() and bu.is_active
  )
  );

alter policy "payment_methods_insert" on public.payment_methods
  with check (
  business_account_id in (
    select ba.id from public.business_accounts ba
    join public.business_users bu on bu.business_account_id = ba.id
    where bu.auth_user_id = auth.uid() and bu.is_active
  )
  );

alter policy "payment_methods_update" on public.payment_methods
  using (
  business_account_id in (
    select ba.id from public.business_accounts ba
    join public.business_users bu on bu.business_account_id = ba.id
    where bu.auth_user_id = auth.uid() and bu.is_active
  )
  );

alter policy "payment_methods_delete" on public.payment_methods
  using (
  business_account_id in (
    select ba.id from public.business_accounts ba
    join public.business_users bu on bu.business_account_id = ba.id
    where bu.auth_user_id = auth.uid() and bu.is_active
  )
  );

alter policy "business_logos_insert" on storage.objects
  with check (
  bucket_id = 'business-logos' and (storage.foldername(name))[1] in (
    select ba.id::text from public.business_accounts ba
    join public.business_users bu on ba.id = bu.business_account_id
    where bu.auth_user_id = auth.uid() and bu.is_active
  )
  );

alter policy "business_logos_update" on storage.objects
  using (
  bucket_id = 'business-logos' and (storage.foldername(name))[1] in (
    select ba.id::text from public.business_accounts ba
    join public.business_users bu on ba.id = bu.business_account_id
    where bu.auth_user_id = auth.uid() and bu.is_active
  )
  );

alter policy "business_logos_delete" on storage.objects
  using (
  bucket_id = 'business-logos' and (storage.foldername(name))[1] in (
    select ba.id::text from public.business_accounts ba
    join public.business_users bu on ba.id = bu.business_account_id
    where bu.auth_user_id = auth.uid() and bu.is_active
  )
  );
