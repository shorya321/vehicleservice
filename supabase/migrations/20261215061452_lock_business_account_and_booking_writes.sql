-- The owner UPDATE policy on business_accounts and the member INSERT/UPDATE policies on
-- business_bookings have no column limit, so a signed-in business user could set their
-- own wallet_balance, approve their own account or create a paid booking through the API.
-- Signed-in users keep UPDATE on four harmless account columns only. The server
-- (service_role) and SECURITY DEFINER functions (owner postgres) are not affected.
-- Reads are not affected.
revoke insert, update, delete, truncate on public.business_accounts, public.business_bookings
  from anon, authenticated;

grant update (brand_name, theme_config, notification_preferences, updated_at)
  on public.business_accounts to authenticated;

-- Takes any business id with no ownership check. Nothing calls it.
revoke execute on function public.update_last_low_balance_alert(uuid)
  from public, anon, authenticated;
