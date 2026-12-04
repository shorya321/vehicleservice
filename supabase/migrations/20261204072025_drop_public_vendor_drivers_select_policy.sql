-- Applied via Supabase MCP apply_migration; version 20261204072025 is the one the
-- server recorded. This file is a mirror for history, not a deploy path (see README.md).
--
-- "Public can view all drivers" (added by 20251117_add_public_vendor_drivers_policy,
-- USING (true), TO public) let anyone holding the anon key read every driver's DOB,
-- licence, phone, email, address and emergency contacts, and let every vendor read
-- every other vendor's drivers.
--
-- Its only consumer, the business booking detail page, now reads drivers with the
-- service-role client, as do the admin, customer-account and email paths. Vendors keep
-- "Vendors can view own drivers"; admins keep "Admin full access to drivers". All
-- functions that read vendor_drivers are SECURITY DEFINER.
--
-- Rollback:
--   CREATE POLICY "Public can view all drivers" ON public.vendor_drivers
--   FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public can view all drivers" ON public.vendor_drivers;
