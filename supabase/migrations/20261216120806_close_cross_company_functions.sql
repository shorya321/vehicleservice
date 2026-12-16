-- Close five functions that let any signed-in user act on another company.
--
-- Each runs with the owner's rights and checked nothing about the caller, so a customer login
-- could read a company's wallet balance, write and change its notification records, use up its
-- quotation numbers, and list every company's id and booking count.

-- 1. Quotation numbers come only from saving a quotation.
--    The trigger ran with the rights of whoever saved, so it needed them to be able to call the
--    number function directly. Running as its owner, it no longer does. Deliberately not guarded
--    with can_access_business_account: that is for owners, and staff create quotations too.
alter function public.set_quotation_number() security definer;

-- 2. Nothing but that trigger and the server calls these.
revoke execute on function
  public.generate_quotation_number(uuid),
  public.check_low_balance_alert(uuid),
  public.record_wallet_notification(uuid, varchar, varchar, varchar, text, text, jsonb),
  public.update_notification_status(uuid, varchar, text)
from public, anon, authenticated;

-- 3. The admin Businesses page calls this with the admin's own login, so it stays callable and
--    answers only an admin or the server. Everyone else gets no rows.
create or replace function public.get_business_booking_counts()
returns table(business_account_id uuid, total_bookings bigint)
language sql
security definer
set search_path to 'public'
as $function$
  SELECT
    business_account_id,
    COUNT(*) as total_bookings
  FROM business_bookings
  WHERE (SELECT coalesce(auth.role(), '') = 'service_role' OR public.is_admin(auth.uid()))
  GROUP BY business_account_id;
$function$;
