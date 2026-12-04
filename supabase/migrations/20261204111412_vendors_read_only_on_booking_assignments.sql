-- Applied with Supabase MCP apply_migration; the server recorded version 20261204111412.
-- Mirror only: see supabase/migrations/README.md. Never `supabase db push`.
--
-- Vendors could insert, update and delete booking_assignments directly through the
-- REST API (FOR ALL policy), skipping every server-side check: self-assigning any paid
-- booking as accepted, marking a trip completed, putting another vendor's driver on a
-- trip, reviving cancelled rows, deleting history. Vendor writes go through server
-- actions with the service role since a4685c41 (app/vendor/bookings/actions.ts), so the
-- vendor policy only needs to read. Admin, customer and driver policies are unchanged.
--
-- Applied only after a4685c41 was pushed: the old code wrote through this policy, and a
-- write RLS blocks returns no error, so it would have reported success and saved nothing.
--
-- Rollback:
--   drop policy if exists "Vendors can view their assignments" on public.booking_assignments;
--   create policy "Vendors can manage their assignments" on public.booking_assignments
--     for all to authenticated
--     using (vendor_id in (select vendor_applications.id from public.vendor_applications
--                          where vendor_applications.user_id = auth.uid()));

drop policy if exists "Vendors can manage their assignments" on public.booking_assignments;

create policy "Vendors can view their assignments"
  on public.booking_assignments
  for select
  to authenticated
  using (
    vendor_id in (
      select vendor_applications.id
      from public.vendor_applications
      where vendor_applications.user_id = (select auth.uid())
    )
  );
