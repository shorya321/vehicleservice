-- Vendor audit 2026-12-04 follow-up: close trips nobody marked completed.
--
-- A trip only reaches `completed` when the vendor clicks Mark Completed. Nobody did, so
-- trips stayed "accepted" / "confirmed" forever: dashboards read 0 completed and 0 revenue,
-- month-old trips counted as Upcoming, finished trips kept their future-tense promises on
-- the customer page. Driver and vehicle were never stuck: availability is judged by hold
-- time windows, not by status.
--
-- This job completes an accepted trip once its trip end (pickup + estimated hours) is more
-- than 24 hours behind us, giving the vendor a full day to do it and admin a day to cancel
-- a no-show first (a completed business booking cannot be refunded).
--
-- Additive only: one nullable column and one function. Nothing runs until a pg_cron job
-- calls it.

alter table public.booking_assignments
  add column if not exists auto_completed_at timestamptz;

comment on column public.booking_assignments.auto_completed_at is
  'Set when auto_complete_finished_trips closed this assignment because nobody marked it completed. completed_at then holds the trip end, not the moment of the run.';

create or replace function public.auto_complete_finished_trips(
  p_dry_run boolean default false,
  -- Testing only: restrict the run to these assignments. NULL (the scheduled call) means all.
  p_assignment_ids uuid[] default null
)
returns table (assignment_id uuid, trip_ref text, trip_end timestamptz, outcome text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  -- Hours after the trip ends before the system steps in.
  c_grace constant interval := interval '24 hours';
  -- Same default as DEFAULT_TRIP_DURATION_HOURS in lib/vendor/bookings/duration.ts.
  c_default_hours constant integer := 3;
  r record;
  v_booking_status text;
  v_assignment_status text;
  v_vendor_name text;
begin
  for r in
    select ba.id,
           ba.booking_id,
           ba.business_booking_id,
           ba.vendor_id,
           coalesce(b.pickup_datetime, bb.pickup_datetime) as pickup,
           coalesce(ba.estimated_duration_hours, c_default_hours) as hours,
           coalesce(b.trip_number, b.booking_number, bb.trip_number, bb.booking_number) as ref
    from booking_assignments ba
    left join bookings b on b.id = ba.booking_id
    left join business_bookings bb on bb.id = ba.business_booking_id
    where ba.status = 'accepted'
      and (p_assignment_ids is null or ba.id = any (p_assignment_ids))
      and coalesce(b.booking_status, bb.booking_status) not in ('cancelled', 'refunded')
      and coalesce(b.pickup_datetime, bb.pickup_datetime)
          + make_interval(hours => coalesce(ba.estimated_duration_hours, c_default_hours))
          + c_grace <= now()
    order by 5
  loop
    assignment_id := r.id;
    trip_ref := r.ref;
    trip_end := r.pickup + make_interval(hours => r.hours);

    if p_dry_run then
      outcome := 'would_complete';
      return next;
      continue;
    end if;

    -- One subtransaction per trip: a failure rolls back that trip only and the run goes on.
    begin
      -- Lock the booking before the assignment, the order admin's cancel takes them, so an
      -- admin cancelling at this moment either finishes first (and we skip) or waits for us.
      if r.booking_id is not null then
        select booking_status into v_booking_status from bookings where id = r.booking_id for update;
      else
        select booking_status into v_booking_status from business_bookings where id = r.business_booking_id for update;
      end if;
      -- A vendor clicking Mark Completed now either finished first (status no longer
      -- accepted, we skip) or waits and then gets its "can no longer be completed" refusal.
      select status into v_assignment_status from booking_assignments where id = r.id for update;

      if v_booking_status in ('cancelled', 'refunded') then
        outcome := 'skipped_booking_' || v_booking_status;
      elsif v_assignment_status is distinct from 'accepted' then
        outcome := 'skipped_assignment_' || coalesce(v_assignment_status, 'missing');
      else
        update booking_assignments
           set status = 'completed',
               completed_at = trip_end,
               auto_completed_at = now(),
               updated_at = now()
         where id = r.id;

        if r.booking_id is not null then
          -- Fires the usual in-app notices (customer and vendor: "is now Completed").
          update bookings
             set booking_status = 'completed', updated_at = now()
           where id = r.booking_id and booking_status <> 'completed';
        elsif v_booking_status <> 'completed' then
          -- The status trigger would log this as completed by the vendor. Write it as the
          -- system instead; the in-app business notice still fires.
          perform set_config('app.skip_activity_status_log', '1', true);
          update business_bookings
             set booking_status = 'completed'
           where id = r.business_booking_id;
          perform set_config('app.skip_activity_status_log', '', true);

          select va.business_name into v_vendor_name
            from vendor_applications va where va.id = r.vendor_id;

          perform log_business_activity(
            p_business_account_id => bb.business_account_id,
            p_action => 'booking.completed',
            p_category => 'booking',
            p_actor_type => 'system',
            p_actor_name => 'Automatic completion',
            p_severity => 'important',
            p_entity_type => 'business_booking',
            p_entity_id => bb.id,
            p_entity_label => bb.booking_number,
            p_changes => jsonb_build_object(
              'booking_status', jsonb_build_object('from', v_booking_status, 'to', 'completed')),
            p_amount => bb.total_price,
            p_currency => 'AED',
            p_metadata => jsonb_strip_nulls(jsonb_build_object(
              'previous_status', v_booking_status,
              'new_status', 'completed',
              'vendor_name', v_vendor_name,
              'auto_completed', true,
              'trip_end', trip_end)))
          from business_bookings bb
          where bb.id = r.business_booking_id;
        end if;

        -- Release the holds, as the vendor's Mark Completed does. They ended a day ago.
        delete from resource_schedules where booking_assignment_id = r.id;

        outcome := 'completed';
      end if;
    exception when others then
      outcome := 'error: ' || sqlerrm;
    end;

    return next;
  end loop;
end;
$$;

revoke all on function public.auto_complete_finished_trips(boolean, uuid[]) from public, anon, authenticated;
