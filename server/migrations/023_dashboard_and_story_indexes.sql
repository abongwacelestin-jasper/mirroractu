-- Indexes for the dashboard's visits list and for story text search.
--
-- events_visit_recent   The visits list (/admin/visits) asks for events with a visit code in the
--                       last 1, 7 or 30 days, then groups them by visit. events_visit leads with
--                       the visit code, so it cannot serve a time range; this one leads with the
--                       time and holds only events that belong to a visit.
--                       A country filter is applied to these rows: a (country, at) index was
--                       tried and the planner never chose it, so there is none.
-- stories_data_trgm     /stories?q= matches any part of a story (data::text ILIKE '%…%'), which
--                       no ordinary index can serve. A trigram index can, when pg_trgm is
--                       available (021 already tries to create it); without it, search still
--                       works by reading the table, which holds only the newsroom's own stories.
--
-- Migrations run inside a transaction (db.ts), so plain CREATE INDEX, not CONCURRENTLY.

CREATE INDEX IF NOT EXISTS events_visit_recent ON events (at DESC) WHERE visit IS NOT NULL;

DO $$
DECLARE s text;
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm unavailable (%): story search reads the table', SQLERRM;
  END;
  SELECT n.nspname INTO s FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm';
  IF s IS NOT NULL THEN
    EXECUTE format('CREATE INDEX IF NOT EXISTS stories_data_trgm ON stories USING gin ((data::text) %I.gin_trgm_ops)', s);
  END IF;
END
$$;
