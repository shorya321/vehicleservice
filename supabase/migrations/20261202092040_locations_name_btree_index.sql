-- Admin All Locations and zone Location Assignment sort by name with LIMIT.
-- Without a btree on name, Postgres sorts all ~111k rows per page (9s cold
-- under RLS, past the 8s authenticated statement_timeout). Searches keep their
-- trigram plans because the app orders them NULLS FIRST.
create index if not exists idx_locations_name on public.locations (name);
