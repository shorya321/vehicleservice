-- Round trip, multi-city and hourly bookings logged their pickup in UTC.
--
-- create_business_trip_with_wallet_deduction wrote pickup_clause with to_char() and no zone, so
-- the text read four hours early. create_booking_with_wallet_deduction (one way) already
-- converts with platform_timezone(). The activity page re-renders from pickup_at and was right;
-- the CSV export's Details column copies the stored text and was not.
--
-- The function also charges the wallet, so it is not retyped here. Its live definition is read
-- back and exactly one line is swapped; anything unexpected aborts the whole migration.
do $m$
declare
  v_def text := pg_get_functiondef('public.create_business_trip_with_wallet_deduction'::regproc);
  v_new text;
begin
  v_new := replace(v_def, 'to_char(v_first_pickup, ''DD Mon YYYY at HH24:MI'')', 'to_char(v_first_pickup AT TIME ZONE platform_timezone(), ''DD Mon YYYY at HH24:MI'')');
  if v_new = v_def then
    raise exception 'trip pickup line not found, nothing changed';
  end if;
  execute v_new;
end
$m$;

-- The entries already written. Each carries the raw instant in pickup_at, so the text is rebuilt
-- from that, as 20260811092844 did for one way bookings. Only wrong rows change.
update business_activity_logs
set metadata = jsonb_set(
      metadata,
      '{pickup_clause}',
      to_jsonb(' for ' || to_char((metadata ->> 'pickup_at')::timestamptz AT TIME ZONE platform_timezone(), 'DD Mon YYYY at HH24:MI'))
    )
where action = 'booking.created'
  and metadata ? 'leg_count'
  and metadata ? 'pickup_at'
  and metadata ->> 'pickup_clause' is distinct from
      ' for ' || to_char((metadata ->> 'pickup_at')::timestamptz AT TIME ZONE platform_timezone(), 'DD Mon YYYY at HH24:MI');
