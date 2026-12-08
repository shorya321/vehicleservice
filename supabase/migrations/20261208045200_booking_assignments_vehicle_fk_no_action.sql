-- A vehicle used by any trip cannot be deleted (vendor audit 2026-12-04, #9).
-- Was ON DELETE SET NULL: deleting a vehicle silently cleared it off its trips.
-- The app refuses first; this closes the race between that check and the delete.
-- NO ACTION, not RESTRICT: checked at end of statement, so deleting a whole vendor
-- (which cascades its vehicles and its assignments together) still works.
-- Undo: same statement with ON DELETE SET NULL.
alter table public.booking_assignments
  drop constraint booking_assignments_vehicle_id_fkey,
  add constraint booking_assignments_vehicle_id_fkey
    foreign key (vehicle_id) references public.vehicles(id) on delete no action;
