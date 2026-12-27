-- ============================================================
-- NEWSLETTER: people who sign up from the link in bio page
-- ============================================================
--
-- One row per email. Same security model as the rest of the app (see
-- supabase-migration-lockdown-rls.sql): row level security is on and there
-- are no policies, so the browser's key gets nothing. Only the server route
-- (src/app/api/newsletter/route.ts), using the service role key, can write.
--
-- Safe to run more than once.
-- ============================================================

CREATE TABLE IF NOT EXISTS newsletter (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  email       TEXT NOT NULL UNIQUE,           -- stored lower-case
  source      TEXT NOT NULL DEFAULT ''        -- e.g. link-in-bio
);

ALTER TABLE newsletter ENABLE ROW LEVEL SECURITY;
ALTER TABLE newsletter FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE newsletter FROM anon, authenticated;
GRANT ALL ON TABLE newsletter TO service_role;
