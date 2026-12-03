-- Deleting a vehicle category used to CASCADE-delete every vehicle type in it
-- (and, through them, their hourly packages). Keep the types instead and move
-- them to "No category", the same rule vehicles.category_id already uses.
-- vehicle_types.category_id is nullable and the app already supports a type
-- with no category. One statement, so the table is never without the FK.
alter table public.vehicle_types
  drop constraint vehicle_types_category_id_fkey,
  add constraint vehicle_types_category_id_fkey
    foreign key (category_id) references public.vehicle_categories(id) on delete set null;
