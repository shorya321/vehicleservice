-- Business booking numbers (B2B-YYYYMMDD-NNNN) came from COUNT(*) + 1 of today's
-- business_bookings. Trashing one of today's bookings lowered the count, so the next
-- number already existed and every business booking failed on
-- business_bookings_booking_number_key until midnight. Two bookings at the same moment
-- got the same count, and the day was the UTC day, not the operating day.
--
-- Now one counter row per operating day. The first number of a day starts above the
-- highest number that day already holds, live or in the trash (a restore brings its
-- number back), so old-scheme numbers and restores never clash. The counter row lock
-- serialises concurrent bookings. Existing numbers are not touched.

CREATE TABLE IF NOT EXISTS public.business_booking_number_counters (
  day date PRIMARY KEY,
  last_value integer NOT NULL CHECK (last_value > 0)
);

ALTER TABLE public.business_booking_number_counters ENABLE ROW LEVEL SECURITY;
-- No policies: only the SECURITY DEFINER function below reads or writes it.
REVOKE ALL ON public.business_booking_number_counters FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.next_business_booking_number(p_at timestamptz DEFAULT now())
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_day date := (p_at AT TIME ZONE platform_timezone())::date;
  v_prefix text := 'B2B-' || to_char(v_day, 'YYYYMMDD') || '-';
  v_seed integer;
  v_next integer;
  v_number text;
BEGIN
  -- Only read when the day has no counter yet: the highest suffix already used that day.
  IF NOT EXISTS (SELECT 1 FROM business_booking_number_counters WHERE day = v_day) THEN
    SELECT coalesce(max(n), 0) INTO v_seed FROM (
      SELECT substring(booking_number FROM length(v_prefix) + 1)::int AS n
        FROM business_bookings
       WHERE booking_number LIKE v_prefix || '%'
         AND substring(booking_number FROM length(v_prefix) + 1) ~ '^[0-9]+$'
      UNION ALL
      SELECT substring(b->>'booking_number' FROM length(v_prefix) + 1)::int
        FROM deleted_bookings d, jsonb_array_elements(coalesce(d.snapshot->'bookings', '[]'::jsonb)) b
       WHERE d.source = 'business'
         AND b->>'booking_number' LIKE v_prefix || '%'
         AND substring(b->>'booking_number' FROM length(v_prefix) + 1) ~ '^[0-9]+$'
    ) used;
  END IF;

  LOOP
    INSERT INTO business_booking_number_counters AS c (day, last_value)
    VALUES (v_day, coalesce(v_seed, 0) + 1)
    ON CONFLICT (day) DO UPDATE SET last_value = c.last_value + 1
    RETURNING c.last_value INTO v_next;

    v_number := v_prefix || lpad(v_next::text, greatest(4, length(v_next::text)), '0');
    -- A number typed in by hand could sit ahead of the counter: skip past it.
    EXIT WHEN NOT EXISTS (SELECT 1 FROM business_bookings WHERE booking_number = v_number);
  END LOOP;

  RETURN v_number;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.next_business_booking_number(timestamptz) FROM PUBLIC, anon, authenticated;

-- Kept for anything that still calls it by name.
CREATE OR REPLACE FUNCTION public.generate_booking_number()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT next_business_booking_number(now());
$function$;

REVOKE EXECUTE ON FUNCTION public.generate_booking_number() FROM PUBLIC, anon, authenticated;

-- The trigger runs as the inserting role, so it must be definer to reach the counter.
CREATE OR REPLACE FUNCTION public.set_booking_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.booking_number IS NULL THEN
    NEW.booking_number := next_business_booking_number(now());
  END IF;
  RETURN NEW;
END;
$function$;
