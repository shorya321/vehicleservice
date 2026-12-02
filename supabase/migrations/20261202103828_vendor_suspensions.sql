-- Vendor suspension: an approved vendor keeps login, role and data, but is not
-- offered new work, cannot accept work, and cannot create new direct bookings.
--
-- Lives in its own table, not on vendor_applications: the policy "Approved
-- vendors can update business profile" lets a vendor update their own
-- application row, so a flag there could be cleared by the vendor. Vendors may
-- only read their own rows here; every write goes through the RPCs below.

create table if not exists public.vendor_suspensions (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendor_applications(id) on delete cascade,
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  suspended_by uuid references public.profiles(id) on delete set null,
  suspended_at timestamptz not null default now(),
  lifted_by uuid references public.profiles(id) on delete set null,
  lifted_at timestamptz,
  lift_note text check (lift_note is null or length(lift_note) <= 2000)
);

-- At most one active suspension per vendor; lifted rows stay as history.
create unique index if not exists vendor_suspensions_one_active
  on public.vendor_suspensions (vendor_id) where lifted_at is null;
create index if not exists vendor_suspensions_vendor_idx
  on public.vendor_suspensions (vendor_id, suspended_at desc);

alter table public.vendor_suspensions enable row level security;

drop policy if exists "Admins can view vendor suspensions" on public.vendor_suspensions;
create policy "Admins can view vendor suspensions" on public.vendor_suspensions
  for select to authenticated
  using ((select public.is_admin((select auth.uid()))));

drop policy if exists "Vendors can view their own suspensions" on public.vendor_suspensions;
create policy "Vendors can view their own suspensions" on public.vendor_suspensions
  for select to authenticated
  using (vendor_id in (
    select va.id from public.vendor_applications va where va.user_id = (select auth.uid())
  ));

revoke insert, update, delete on public.vendor_suspensions from anon, authenticated;

create or replace function public.is_vendor_suspended(p_vendor_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.vendor_suspensions
    where vendor_id = p_vendor_id and lifted_at is null
  );
$$;

-- Work still open for a vendor: an assignment waiting on them or accepted by
-- them whose trip has not happened yet. Accepted trips in the past are not
-- counted: booking_status is rarely set to completed, so they would block forever.
create or replace function public.vendor_open_assignments(p_vendor_id uuid)
returns table (assignment_id uuid, status text, booking_ref text, pickup_datetime timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $$
  select ba.id,
         ba.status,
         coalesce(b.booking_number, bb.booking_number, bb.reference_number),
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

create or replace function public.suspend_vendor(p_vendor_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_status text;
  v_user_id uuid;
  v_pending int;
  v_accepted int;
  v_refs text[];
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and (auth.uid() is null or not public.is_admin(auth.uid())) then
    return jsonb_build_object('error', 'Unauthorized');
  end if;

  if v_reason = '' then
    return jsonb_build_object('error', 'A reason is required');
  end if;
  if length(v_reason) > 2000 then
    return jsonb_build_object('error', 'Reason is too long (2000 characters max)');
  end if;

  -- Serialises with assignment writes: the booking_assignments guard takes a
  -- KEY SHARE lock on this row, which conflicts with FOR UPDATE.
  select status, user_id into v_status, v_user_id
  from public.vendor_applications where id = p_vendor_id
  for update;

  if not found then
    return jsonb_build_object('error', 'Vendor not found');
  end if;
  if v_status <> 'approved' then
    return jsonb_build_object('error', 'Only an approved vendor can be suspended');
  end if;
  if public.is_vendor_suspended(p_vendor_id) then
    return jsonb_build_object('error', 'This vendor is already suspended');
  end if;

  select count(*) filter (where status = 'pending'),
         count(*) filter (where status = 'accepted'),
         (array_agg(booking_ref))[1:5]
    into v_pending, v_accepted, v_refs
  from public.vendor_open_assignments(p_vendor_id);

  if v_pending > 0 or v_accepted > 0 then
    return jsonb_build_object(
      'blocked', true,
      'pending', v_pending,
      'accepted', v_accepted,
      'refs', to_jsonb(coalesce(v_refs, array[]::text[]))
    );
  end if;

  insert into public.vendor_suspensions (vendor_id, reason, suspended_by)
  values (p_vendor_id, v_reason, auth.uid());

  perform public.create_vendor_notification(
    p_vendor_id, 'system', 'vendor_suspended',
    'Your vendor account is suspended',
    'You will not receive or accept new bookings until it is reinstated. Reason: ' || v_reason,
    jsonb_build_object('reason', v_reason),
    '/vendor/dashboard'
  );

  return jsonb_build_object('success', true);
end;
$$;

create or replace function public.reinstate_vendor(p_vendor_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and (auth.uid() is null or not public.is_admin(auth.uid())) then
    return jsonb_build_object('error', 'Unauthorized');
  end if;
  if v_note is not null and length(v_note) > 2000 then
    return jsonb_build_object('error', 'Note is too long (2000 characters max)');
  end if;

  update public.vendor_suspensions
  set lifted_at = now(), lifted_by = auth.uid(), lift_note = v_note
  where vendor_id = p_vendor_id and lifted_at is null;

  if not found then
    return jsonb_build_object('error', 'This vendor is not suspended');
  end if;

  perform public.create_vendor_notification(
    p_vendor_id, 'system', 'vendor_reinstated',
    'Your vendor account is active again',
    'You can receive and accept bookings again.',
    null,
    '/vendor/dashboard'
  );

  return jsonb_build_object('success', true);
end;
$$;

-- Backstop for every path (server actions, direct API writes, a stale admin
-- modal): a suspended vendor gets no new or re-opened assignment and cannot
-- accept one. Completing, rejecting, cancelling, changing duration or driver
-- are untouched.
create or replace function public.guard_suspended_vendor_assignment()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status in ('pending', 'accepted')
     and (tg_op = 'INSERT' or old.status is distinct from new.status
          or old.vendor_id is distinct from new.vendor_id) then
    perform 1 from public.vendor_applications where id = new.vendor_id for key share;
    if public.is_vendor_suspended(new.vendor_id) then
      raise exception 'This vendor is suspended and cannot take bookings'
        using errcode = 'P0001', hint = 'vendor_suspended';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_suspended_vendor_assignment on public.booking_assignments;
create trigger trg_guard_suspended_vendor_assignment
  before insert or update on public.booking_assignments
  for each row execute function public.guard_suspended_vendor_assignment();

create or replace function public.guard_suspended_vendor_direct_booking()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  perform 1 from public.vendor_applications where id = new.vendor_id for key share;
  if public.is_vendor_suspended(new.vendor_id) then
    raise exception 'Your vendor account is suspended. New offline bookings are paused until it is reinstated.'
      using errcode = 'P0001', hint = 'vendor_suspended';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_suspended_vendor_direct_booking on public.vendor_direct_bookings;
create trigger trg_guard_suspended_vendor_direct_booking
  before insert on public.vendor_direct_bookings
  for each row execute function public.guard_suspended_vendor_direct_booking();

revoke all on function public.suspend_vendor(uuid, text) from public, anon;
revoke all on function public.reinstate_vendor(uuid, text) from public, anon;
revoke all on function public.vendor_open_assignments(uuid) from public, anon;
revoke all on function public.guard_suspended_vendor_assignment() from public, anon, authenticated;
revoke all on function public.guard_suspended_vendor_direct_booking() from public, anon, authenticated;
grant execute on function public.suspend_vendor(uuid, text) to authenticated, service_role;
grant execute on function public.reinstate_vendor(uuid, text) to authenticated, service_role;
revoke all on function public.vendor_open_assignments(uuid) from authenticated;
grant execute on function public.vendor_open_assignments(uuid) to service_role;
revoke all on function public.is_vendor_suspended(uuid) from public, anon;
grant execute on function public.is_vendor_suspended(uuid) to authenticated, service_role;
