-- Applied via Supabase MCP apply_migration; version 20261204092403 is the one the
-- server recorded. This file is a mirror for history, not a deploy path (see README.md).
--
-- A vendor may only block (resource_unavailability) or schedule (resource_schedules) its
-- own drivers and vehicles, of the stated type.
--
-- Before, INSERT checked only that vendor_id was the caller's, and UPDATE had no WITH
-- CHECK at all. A vendor could therefore save a row on another vendor's driver or
-- vehicle, or move one of its own rows onto one, through the REST API or the
-- markResourceUnavailable action. The owner cannot see that row (SELECT is own-vendor
-- only), yet validate_vendor_direct_booking_no_online_overlap (SECURITY DEFINER) matches
-- rows by resource id alone, so the owner's offline bookings for it were refused.
--
-- Unaffected:
--   - accept / change duration / cancel write resource_schedules with the service-role
--     client (createSchedule, updateScheduleWindow, removeSchedule), which bypasses RLS;
--   - SELECT and DELETE policies, and the admin ALL policies, are unchanged;
--   - existing data: 0 unavailability rows and all schedule rows already satisfied this.
-- Verified with a rolled-back matrix before and after: own driver/vehicle insert, own
-- update, own delete, admin insert and service-role writes allowed; another vendor's
-- driver/vehicle, type mismatch and moving a row onto another vendor's resource refused.
--
-- Rollback (restores the previous, vendor_id-only rules):
--   DROP POLICY "Vendors can insert their unavailability" ON public.resource_unavailability;
--   DROP POLICY "Vendors can update their unavailability" ON public.resource_unavailability;
--   DROP POLICY "Vendors can insert their schedules" ON public.resource_schedules;
--   DROP POLICY "Vendors can update their schedules" ON public.resource_schedules;
--   CREATE POLICY "Vendors can insert their unavailability" ON public.resource_unavailability
--     FOR INSERT TO public WITH CHECK (vendor_id IN (SELECT id FROM public.vendor_applications WHERE user_id = auth.uid()));
--   CREATE POLICY "Vendors can update their unavailability" ON public.resource_unavailability
--     FOR UPDATE TO public USING (vendor_id IN (SELECT id FROM public.vendor_applications WHERE user_id = auth.uid()));
--   CREATE POLICY "Vendors can insert their schedules" ON public.resource_schedules
--     FOR INSERT TO public WITH CHECK (vendor_id IN (SELECT id FROM public.vendor_applications WHERE user_id = auth.uid()));
--   CREATE POLICY "Vendors can update their schedules" ON public.resource_schedules
--     FOR UPDATE TO public USING (vendor_id IN (SELECT id FROM public.vendor_applications WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Vendors can insert their unavailability" ON public.resource_unavailability;
DROP POLICY IF EXISTS "Vendors can update their unavailability" ON public.resource_unavailability;

CREATE POLICY "Vendors can insert their unavailability" ON public.resource_unavailability
FOR INSERT TO public
WITH CHECK (
  vendor_id IN (SELECT vendor_applications.id FROM public.vendor_applications WHERE vendor_applications.user_id = auth.uid())
  AND (
    (resource_type = 'driver' AND EXISTS (SELECT 1 FROM public.vendor_drivers d
       WHERE d.id = resource_unavailability.resource_id AND d.vendor_id = resource_unavailability.vendor_id))
    OR
    (resource_type = 'vehicle' AND EXISTS (SELECT 1 FROM public.vehicles v
       WHERE v.id = resource_unavailability.resource_id AND v.business_id = resource_unavailability.vendor_id))
  )
);

CREATE POLICY "Vendors can update their unavailability" ON public.resource_unavailability
FOR UPDATE TO public
USING (
  vendor_id IN (SELECT vendor_applications.id FROM public.vendor_applications WHERE vendor_applications.user_id = auth.uid())
)
WITH CHECK (
  vendor_id IN (SELECT vendor_applications.id FROM public.vendor_applications WHERE vendor_applications.user_id = auth.uid())
  AND (
    (resource_type = 'driver' AND EXISTS (SELECT 1 FROM public.vendor_drivers d
       WHERE d.id = resource_unavailability.resource_id AND d.vendor_id = resource_unavailability.vendor_id))
    OR
    (resource_type = 'vehicle' AND EXISTS (SELECT 1 FROM public.vehicles v
       WHERE v.id = resource_unavailability.resource_id AND v.business_id = resource_unavailability.vendor_id))
  )
);

DROP POLICY IF EXISTS "Vendors can insert their schedules" ON public.resource_schedules;
DROP POLICY IF EXISTS "Vendors can update their schedules" ON public.resource_schedules;

CREATE POLICY "Vendors can insert their schedules" ON public.resource_schedules
FOR INSERT TO public
WITH CHECK (
  vendor_id IN (SELECT vendor_applications.id FROM public.vendor_applications WHERE vendor_applications.user_id = auth.uid())
  AND (
    (resource_type = 'driver' AND EXISTS (SELECT 1 FROM public.vendor_drivers d
       WHERE d.id = resource_schedules.resource_id AND d.vendor_id = resource_schedules.vendor_id))
    OR
    (resource_type = 'vehicle' AND EXISTS (SELECT 1 FROM public.vehicles v
       WHERE v.id = resource_schedules.resource_id AND v.business_id = resource_schedules.vendor_id))
  )
);

CREATE POLICY "Vendors can update their schedules" ON public.resource_schedules
FOR UPDATE TO public
USING (
  vendor_id IN (SELECT vendor_applications.id FROM public.vendor_applications WHERE vendor_applications.user_id = auth.uid())
)
WITH CHECK (
  vendor_id IN (SELECT vendor_applications.id FROM public.vendor_applications WHERE vendor_applications.user_id = auth.uid())
  AND (
    (resource_type = 'driver' AND EXISTS (SELECT 1 FROM public.vendor_drivers d
       WHERE d.id = resource_schedules.resource_id AND d.vendor_id = resource_schedules.vendor_id))
    OR
    (resource_type = 'vehicle' AND EXISTS (SELECT 1 FROM public.vehicles v
       WHERE v.id = resource_schedules.resource_id AND v.business_id = resource_schedules.vendor_id))
  )
);
