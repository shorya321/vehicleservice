-- Quote the trip number the admin screens show (trip_number || booking_number),
-- not the internal booking number. Logic unchanged.
create or replace function public.vendor_open_assignments(p_vendor_id uuid)
returns table (assignment_id uuid, status text, booking_ref text, pickup_datetime timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $$
  select ba.id,
         ba.status,
         coalesce(b.trip_number, b.booking_number, bb.trip_number, bb.booking_number, bb.reference_number),
         coalesce(b.pickup_datetime, bb.pickup_datetime)
  from public.booking_assignments ba
  left join public.bookings b on b.id = ba.booking_id
  left join public.business_bookings bb on bb.id = ba.business_booking_id
  where ba.vendor_id = p_vendor_id
    and ba.status in ('pending', 'accepted')
    and coalesce(b.pickup_datetime, bb.pickup_datetime) > now()
    and coalesce(b.booking_status::text, bb.booking_status::text, '') not in ('cancelled', 'completed')
  order by 4;
$$;
revoke all on function public.vendor_open_assignments(uuid) from public, anon, authenticated;
grant execute on function public.vendor_open_assignments(uuid) to service_role;
