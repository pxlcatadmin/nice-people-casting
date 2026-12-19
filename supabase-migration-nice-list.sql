-- ============================================================
-- THE NICE LIST — expressions of interest for the Nice People day
-- ============================================================
--
-- One row per person who puts their name down at
-- casting.nicepeople.au/nice-list. Submitting again with the same
-- email updates that person's row instead of adding a second one.
--
-- Same security model as the rest of the app (see
-- supabase-migration-lockdown-rls.sql): row level security is on and
-- there are no policies, so the browser's anon key gets nothing. Only
-- the server route, using the service role key, can read or write.
--
-- Safe to run more than once.
-- ============================================================

CREATE TABLE IF NOT EXISTS nice_list (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  email           TEXT NOT NULL UNIQUE,           -- stored lower-case
  first_name      TEXT NOT NULL,
  last_name       TEXT NOT NULL DEFAULT '',
  city            TEXT NOT NULL DEFAULT '',
  talent_types    TEXT[] NOT NULL DEFAULT '{}',   -- model, creator, actor, other
  represented     TEXT NOT NULL DEFAULT '',       -- yes, no, or blank
  instagram       TEXT NOT NULL DEFAULT '',
  tiktok          TEXT NOT NULL DEFAULT '',
  preferred_days  TEXT NOT NULL DEFAULT '',       -- weekday, weekend, either
  is_adult        BOOLEAN NOT NULL DEFAULT false, -- ticked "I'm 18 or over"
  source          TEXT NOT NULL DEFAULT ''        -- e.g. email, instagram
);

ALTER TABLE nice_list ENABLE ROW LEVEL SECURITY;
ALTER TABLE nice_list FORCE ROW LEVEL SECURITY;

-- Belt and braces: the browser roles get no privileges at all, and the
-- server role is granted access explicitly.
REVOKE ALL ON TABLE nice_list FROM anon, authenticated;
GRANT ALL ON TABLE nice_list TO service_role;

-- Verify. Expect one row: nice_list | true | true | 0
SELECT
  c.relname              AS table_name,
  c.relrowsecurity       AS rls_enabled,
  c.relforcerowsecurity  AS rls_forced,
  (SELECT COUNT(*) FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policy_count
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname = 'nice_list';
