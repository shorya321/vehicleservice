-- A transfer code is 'T' || from abbreviation || to abbreviation. Abbreviations are one
-- or two letters, so two routes could build the same code (H->PO and HP->O are both
-- THPO): the second route silently reused the first route's code and description.
-- Each transfer code now records the route that owns it; a route whose natural code
-- belongs to another route gets that code plus one letter (THPOA). Existing codes and
-- trip numbers are unchanged.

ALTER TABLE public.service_codes
  ADD COLUMN from_location_type_id uuid REFERENCES public.location_types(id) ON DELETE SET NULL,
  ADD COLUMN to_location_type_id   uuid REFERENCES public.location_types(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.service_codes.from_location_type_id IS
  'Transfer route that owns this code (with to_location_type_id). NULL for hand-made and non-transfer codes.';
COMMENT ON COLUMN public.service_codes.to_location_type_id IS
  'Transfer route that owns this code (with from_location_type_id).';

CREATE INDEX service_codes_route_idx
  ON public.service_codes (from_location_type_id, to_location_type_id)
  WHERE from_location_type_id IS NOT NULL;

-- Backfill: the route whose abbreviations build the code AND whose labels match the
-- stored description. Checked before applying: 844 of 845 transfer rows match exactly
-- one route; the remaining one is the generic 'T'.
UPDATE public.service_codes s
   SET from_location_type_id = f.id,
       to_location_type_id   = t.id
  FROM public.location_types f, public.location_types t
 WHERE s.service_type = 'transfer'
   AND s.code = 'T' || f.abbreviation || t.abbreviation
   AND s.description = 'Transfer ' || f.label || ' to ' || t.label;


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

    -- The natural code may exist without an owner: made by hand (kept its description,
    -- as before) or left by a deleted type (description rewritten, it named that type).
    IF suffix = 0 THEN
      UPDATE service_codes
         SET description = CASE
               WHEN from_location_type_id IS NULL AND to_location_type_id IS NULL THEN description
               ELSE route_desc
             END,
             from_location_type_id = p_from_location_type_id,
             to_location_type_id   = p_to_location_type_id
       WHERE code = candidate
         AND (from_location_type_id IS NULL OR to_location_type_id IS NULL);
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
