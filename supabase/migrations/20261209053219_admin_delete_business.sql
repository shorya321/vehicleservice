-- Admin business delete: unlink converted quotation items and delete the account in
-- one transaction. Before, the app unlinked first and deleted second, so a failed
-- delete left a live business with its quotation links already cleared.
--
-- business_quotation_items.converted_booking_id is ON DELETE RESTRICT, enforced
-- immediately, so it aborts the account delete even though those items are cascaded
-- away too (via quotations). Clearing the links inside the same transaction is safe:
-- if the delete fails, the update rolls back with it.
CREATE OR REPLACE FUNCTION public.admin_delete_business(p_business_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  -- bqi_conversion_stamp: both columns are null together or set together.
  UPDATE business_quotation_items
     SET converted_booking_id = NULL,
         converted_at = NULL
   WHERE converted_booking_id IN (
     SELECT id FROM business_bookings WHERE business_account_id = p_business_id
   );

  DELETE FROM business_accounts WHERE id = p_business_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business account not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

-- Server-side admin code calls this with the service role only.
REVOKE ALL ON FUNCTION public.admin_delete_business(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_business(uuid) TO service_role;

COMMENT ON FUNCTION public.admin_delete_business(uuid) IS
  'Admin business delete: unlinks converted quotation items and deletes the account atomically. Service role only.';
