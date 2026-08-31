-- Curated photo order for client shortlists.
--
-- `display_photos` is an ordered list of photo URLs chosen for what a client
-- sees. It is deliberately separate from `digis` and `portfolio`, which stay
-- exactly as the applicant submitted them.
--
--   NULL / absent  ->  show [...digis, ...portfolio], the previous behaviour.
--                      All 383 existing submissions keep working untouched.
--   populated      ->  show exactly these URLs, in this order.
--
-- Hiding a photo removes it from display_photos only. The URL remains in
-- digis/portfolio and the file remains in storage, so it can always be
-- restored. Nothing here deletes an applicant's submitted material.
--
-- Photos added by an admin are appended to BOTH display_photos and portfolio,
-- so they become part of the record rather than existing only in the curation.

ALTER TABLE submissions
  ADD COLUMN IF NOT EXISTS display_photos JSONB DEFAULT NULL;

COMMENT ON COLUMN submissions.display_photos IS
  'Ordered photo URLs shown to clients. NULL means fall back to digis + portfolio. Hiding removes from here only; originals are never destroyed.';
