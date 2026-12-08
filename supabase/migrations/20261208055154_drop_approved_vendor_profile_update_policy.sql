-- An approved vendor's business profile is locked (vendor audit 2026-12-04, #10).
-- The page has shown it read-only since approval; this policy still let the vendor
-- change it directly (bank details included) with no log or admin review. The only
-- code that used it, saveBusinessProfile, now refuses approved profiles.
-- Pending edits, rejected resubmits and admin edits use their own policies.
-- Undo: recreate the policy (see UNDO file beside the mirrored migration).
drop policy if exists "Approved vendors can update business profile" on public.vendor_applications;
