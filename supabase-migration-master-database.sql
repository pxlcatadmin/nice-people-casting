-- ============================================================
-- MASTER DATABASE: everyone who has ever given us their email
-- ============================================================
--
-- One row per email, whichever form it came in through. It is also the
-- newsletter list: everyone here whose status is "subscribed" is put on the
-- newsletter list in Resend by src/lib/mailing-list.ts.
--
-- HOW PEOPLE GET IN
-- A trigger on each table that takes an email. It runs inside the database, so
-- it doesn't matter which site or form the row came from:
--
--   submissions     casting applications, become-a-model, talent registration
--   nice_list       workshop
--   newsletter      newsletter form
--   paper_waitlist  Nice Paper waiting list
--   profiles        saved profiles (Google sign-in)
--
-- A NEW FORM WITH ITS OWN TABLE? If the table has a column called email, add
-- its name and a label to the list in part 4 and run this file again.
--
-- DUPLICATES AND UNSUBSCRIBES
-- Someone already here is never added twice: their row just gains the new
-- source. A trigger never changes status, so a person who has unsubscribed
-- stays unsubscribed however many forms they fill in.
--
-- Same security model as the rest of the app (supabase-migration-lockdown-rls.sql):
-- the browser's key gets nothing, only server routes can read or write.
--
-- Safe to run more than once.
-- ============================================================


-- ---------- 1. The table ----------

CREATE TABLE IF NOT EXISTS public.master_database (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email            TEXT NOT NULL UNIQUE CHECK (email = lower(btrim(email))),
  first_name       TEXT NOT NULL DEFAULT '',
  last_name        TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'subscribed' CHECK (status IN ('subscribed', 'unsubscribed')),
  unsubscribed_at  TIMESTAMPTZ,
  sources          TEXT[] NOT NULL DEFAULT '{}',        -- every form they've used
  first_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  synced_at        TIMESTAMPTZ                          -- when they went on the Resend list
);

ALTER TABLE public.master_database ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.master_database FROM anon, authenticated;
GRANT ALL ON TABLE public.master_database TO service_role;

-- One row that remembers when the daily check last ran (api/cron/newsletter-sync).
CREATE TABLE IF NOT EXISTS public.newsletter_sync (
  id        INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_run  TIMESTAMPTZ NOT NULL DEFAULT 'epoch'
);
INSERT INTO public.newsletter_sync (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.newsletter_sync ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.newsletter_sync FROM anon, authenticated;
GRANT ALL ON TABLE public.newsletter_sync TO service_role;


-- ---------- 2. Add one person, or update the row they already have ----------

CREATE OR REPLACE FUNCTION public.master_database_add(
  p_email TEXT, p_first TEXT, p_last TEXT, p_source TEXT, p_seen TIMESTAMPTZ
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_email TEXT := lower(btrim(coalesce(p_email, '')));
BEGIN
  -- Not an email, or one of our own test addresses.
  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' OR v_email ~ '@(resend\.dev|example\.com)$' THEN
    RETURN;
  END IF;

  INSERT INTO public.master_database AS m (email, first_name, last_name, sources, first_seen_at, last_seen_at)
  VALUES (
    v_email, btrim(coalesce(p_first, '')), btrim(coalesce(p_last, '')),
    ARRAY[p_source], coalesce(p_seen, now()), coalesce(p_seen, now())
  )
  ON CONFLICT (email) DO UPDATE SET
    first_name    = CASE WHEN m.first_name = '' THEN excluded.first_name ELSE m.first_name END,
    last_name     = CASE WHEN m.first_name = '' THEN excluded.last_name ELSE m.last_name END,
    sources       = CASE WHEN p_source = ANY (m.sources) THEN m.sources ELSE m.sources || p_source END,
    first_seen_at = least(m.first_seen_at, excluded.first_seen_at),
    last_seen_at  = greatest(m.last_seen_at, excluded.last_seen_at);
END $$;


-- ---------- 3. The trigger ----------

CREATE OR REPLACE FUNCTION public.master_database_track() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  r JSONB := to_jsonb(NEW);
BEGIN
  PERFORM public.master_database_add(r->>'email', r->>'first_name', r->>'last_name', TG_ARGV[0], now());
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Never let this stop someone's application or sign-up from saving.
  RAISE WARNING 'master_database: could not add a person from %: %', TG_TABLE_NAME, SQLERRM;
  RETURN NULL;
END $$;

-- Supabase lets the browser call any public function unless told otherwise.
REVOKE ALL ON FUNCTION public.master_database_add(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.master_database_track() FROM PUBLIC, anon, authenticated;


-- ---------- 4. Watch every table that takes an email, and add who's already there ----------

DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN
    SELECT * FROM (VALUES
      ('submissions',    'casting'),
      ('nice_list',      'workshop'),
      ('newsletter',     'newsletter'),
      ('paper_waitlist', 'nice-paper'),
      ('profiles',       'profile')
    ) AS list(tbl, label)
  LOOP
    IF to_regclass('public.' || t.tbl) IS NULL THEN
      RAISE NOTICE 'Skipped %: no such table', t.tbl;
      CONTINUE;
    END IF;

    EXECUTE format('DROP TRIGGER IF EXISTS master_database_track ON public.%I', t.tbl);
    EXECUTE format(
      'CREATE TRIGGER master_database_track AFTER INSERT OR UPDATE OF email ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.master_database_track(%L)', t.tbl, t.label);

    -- Through jsonb, because not every table has names or the same columns.
    EXECUTE format(
      'SELECT public.master_database_add(r->>''email'', r->>''first_name'', r->>''last_name'', %L, (r->>''created_at'')::timestamptz)
         FROM (SELECT to_jsonb(x) AS r FROM public.%I x) s
        ORDER BY r->>''created_at''', t.label, t.tbl);
  END LOOP;
END $$;
