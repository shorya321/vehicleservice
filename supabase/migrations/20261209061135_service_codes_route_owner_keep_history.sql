-- Follow-up to service_codes_route_owner: a code left behind by a deleted location type
-- keeps its description (its trips belong to that old route). Only a code that never had
-- an owner (made by hand in the admin) is claimed by the route whose natural code it is.
CREATE OR REPLACE FUNCTION public.derive_transfer_service_code(p_from_location_type_id uuid, p_to_location_type_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  from_abbrev  TEXT;
  to_abbrev    TEXT;
  from_label   TEXT;
  to_label     TEXT;
  natural_code TEXT;
  route_desc   TEXT;
  candidate    TEXT;
  owner_from   UUID;
  owner_to     UUID;
  suffix       INT;
BEGIN
  SELECT abbreviation, label INTO from_abbrev, from_label
    FROM location_types WHERE id = p_from_location_type_id;
  SELECT abbreviation, label INTO to_abbrev, to_label
    FROM location_types WHERE id = p_to_location_type_id;

  IF from_abbrev IS NULL OR to_abbrev IS NULL THEN
    RETURN 'T';
  END IF;

  natural_code := 'T' || from_abbrev || to_abbrev;
  route_desc   := 'Transfer ' || COALESCE(from_label, from_abbrev) || ' to ' || COALESCE(to_label, to_abbrev);

  -- suffix 0 is the natural code; 1..26 append A..Z. The first candidate this route
  -- owns, or can create, wins. Race-safe: the insert either lands or meets an existing
  -- row, and ownership is read back before returning.
  FOR suffix IN 0..26 LOOP
    candidate := natural_code || CASE WHEN suffix = 0 THEN '' ELSE chr(64 + suffix) END;

    INSERT INTO service_codes (code, description, service_type, from_location_type_id, to_location_type_id)
    VALUES (candidate, route_desc, 'transfer', p_from_location_type_id, p_to_location_type_id)
    ON CONFLICT (code) DO NOTHING;

    -- A natural code made by hand in the admin has no owner: this route claims it and
    -- the admin's description stays, as it always did.
    IF suffix = 0 THEN
      UPDATE service_codes
         SET from_location_type_id = p_from_location_type_id,
             to_location_type_id   = p_to_location_type_id
       WHERE code = candidate
         AND from_location_type_id IS NULL
         AND to_location_type_id IS NULL;
    END IF;

    SELECT from_location_type_id, to_location_type_id INTO owner_from, owner_to
      FROM service_codes WHERE code = candidate;

    IF owner_from = p_from_location_type_id AND owner_to = p_to_location_type_id THEN
      RETURN candidate;
    END IF;
  END LOOP;

  -- 27 codes taken by other routes cannot happen in practice. Never fail a booking over
  -- a reference prefix: fall back to the old behaviour and say so in the log.
  RAISE WARNING 'derive_transfer_service_code: no free code for % -> %, reusing %',
    p_from_location_type_id, p_to_location_type_id, natural_code;
  RETURN natural_code;
END;
$function$;
