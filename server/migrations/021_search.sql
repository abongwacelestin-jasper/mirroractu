-- Site search over our own records (server/src/headlines/search.ts).
--
-- headline_items      Kept for good from now on (the 14-day prune of items is gone): metadata only,
--                     as before (title, the outlet's short description, outlet, link, picture link,
--                     time, desk lists, country, language). Never the article's text.
--   search_tsv        Generated: title (weight A), description (B), outlet (C), 'simple' config so
--                     English, French and any other language index alike, accents folded when the
--                     unaccent extension is available. GIN index.
--   title trigrams    For close matches ("nairobbi"), when pg_trgm is available.
--   time index        coalesce(published_at, first_seen), for newest-first and the date filters.
-- search_queries      What readers search for, as daily totals per normalised query only: no
--                     address, no reader, no raw log. `sessions` counts different people that day;
--                     who they were is only ever a salted per-day hash in Redis, never here.
--
-- Migrations run inside a transaction (db.ts), so indexes are built with plain CREATE INDEX: the
-- table holds at most a few weeks of headlines at this point (tens of thousands of short rows),
-- which builds in seconds.

-- Accent folding that can sit in a generated column (unaccent() itself is only STABLE).
-- Without the extension (or the right to create it) it folds nothing and search still works.
DO $$
DECLARE s text;
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS unaccent;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'unaccent unavailable (%): search will not fold accents', SQLERRM;
  END;
  SELECT n.nspname INTO s FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'unaccent';
  IF s IS NOT NULL THEN
    EXECUTE format('CREATE OR REPLACE FUNCTION ma_unaccent(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT AS $f$ SELECT %I.unaccent(%L::regdictionary, $1) $f$', s, s || '.unaccent');
  ELSE
    CREATE OR REPLACE FUNCTION ma_unaccent(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT AS $f$ SELECT $1 $f$;
  END IF;
END
$$;

ALTER TABLE headline_items ADD COLUMN search_tsv tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('simple'::regconfig, ma_unaccent(coalesce(title, ''))), 'A') ||
  setweight(to_tsvector('simple'::regconfig, ma_unaccent(coalesce(description, ''))), 'B') ||
  setweight(to_tsvector('simple'::regconfig, ma_unaccent(coalesce(source_name, ''))), 'C')
) STORED;
CREATE INDEX headline_items_search ON headline_items USING gin (search_tsv);
CREATE INDEX headline_items_time ON headline_items ((coalesce(published_at, first_seen)) DESC);
CREATE INDEX headline_items_outlet ON headline_items (source_name);

DO $$
DECLARE s text;
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm unavailable (%): no close-match search', SQLERRM;
  END;
  SELECT n.nspname INTO s FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm';
  IF s IS NOT NULL THEN
    EXECUTE format('CREATE INDEX headline_items_title_trgm ON headline_items USING gin ((ma_unaccent(lower(title))) %I.gin_trgm_ops)', s);
  END IF;
END
$$;

CREATE TABLE search_queries (
  day      date NOT NULL DEFAULT current_date,
  query    text NOT NULL CHECK (length(query) BETWEEN 2 AND 60),
  sessions integer NOT NULL DEFAULT 0,
  searches integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, query)
);
CREATE INDEX search_queries_hot ON search_queries (day DESC, sessions DESC);
