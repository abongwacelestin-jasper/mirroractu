-- The page of a headline from another outlet (/news/<id>), made complete without the article's text.
--
-- headline_meta       What the publisher's own page says ABOUT its article, read from its <head> and
--                     its JSON-LD: bylines, section, tags, site name, times, picture, the publisher's
--                     own preview summary, canonical address, language, whether it is declared
--                     paywalled, and a word count (a number only). Never any of the article's text:
--                     there is no column for it, and every text column is short by constraint.
-- publisher_robots    Each publisher's robots.txt rules for our fetcher, kept a day.
-- wiki_summaries      Wikipedia's own summary of a person, place or organisation (CC BY-SA 4.0),
--                     kept a week, or the fact that there is none (found = false).
-- headline_fetch_usage  Requests a day to publishers and to Wikipedia, for the budgets.
-- headline_reactions  One like or dislike per reader per headline. The reader is a signed-in
--                     reader's id ("r:12") or a salted hash of a random id kept in their browser
--                     ("d:…"); never an address or anything that names them.
-- headline_reports    Readers' reports about a headline page, for staff.

CREATE TABLE headline_meta (
  id            text PRIMARY KEY REFERENCES headline_items(id) ON DELETE CASCADE,
  -- pending: being fetched. ok: read. failed / robots / skipped: nothing usable (GNews's data stands).
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ok', 'failed', 'robots', 'skipped')),
  authors       text[] NOT NULL DEFAULT '{}' CHECK (cardinality(authors) <= 4),
  section       text CHECK (section IS NULL OR length(section) <= 60),
  keywords      text[] NOT NULL DEFAULT '{}' CHECK (cardinality(keywords) <= 8),
  site_name     text CHECK (site_name IS NULL OR length(site_name) <= 80),
  published_at  timestamptz,
  modified_at   timestamptz,
  image         text CHECK (image IS NULL OR length(image) <= 1000),
  description   text CHECK (description IS NULL OR length(description) <= 500),
  canonical     text CHECK (canonical IS NULL OR length(canonical) <= 1000),
  lang          text CHECK (lang IS NULL OR length(lang) <= 12),
  -- isAccessibleForFree as the publisher declares it: false means paywalled. NULL: not declared.
  free          boolean,
  -- How many words the article has: a count, never the words.
  words         integer CHECK (words IS NULL OR words BETWEEN 0 AND 100000),
  error         text CHECK (error IS NULL OR length(error) <= 200),
  fetched_at    timestamptz,
  next_at       timestamptz NOT NULL DEFAULT now()
);
-- Element-level limits that a CHECK on an array cannot express directly.
CREATE FUNCTION headline_meta_short(a text[], max integer) RETURNS boolean LANGUAGE sql IMMUTABLE AS
  $$ SELECT coalesce(bool_and(length(x) <= max), true) FROM unnest(a) AS x $$;
ALTER TABLE headline_meta ADD CONSTRAINT headline_meta_authors_short CHECK (headline_meta_short(authors, 80));
ALTER TABLE headline_meta ADD CONSTRAINT headline_meta_keywords_short CHECK (headline_meta_short(keywords, 40));

CREATE TABLE publisher_robots (
  host       text PRIMARY KEY,
  -- allow: everything allowed (no file); deny: everything refused (unreachable); rules: the group that applies to us.
  kind       text NOT NULL CHECK (kind IN ('allow', 'deny', 'rules')),
  rules      jsonb NOT NULL DEFAULT '[]',
  fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE wiki_summaries (
  -- "en:Uganda"
  key        text PRIMARY KEY CHECK (length(key) <= 300),
  found      boolean NOT NULL,
  title      text,
  extract    text CHECK (extract IS NULL OR length(extract) <= 1200),
  description text CHECK (description IS NULL OR length(description) <= 200),
  url        text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE headline_fetch_usage (
  day      date NOT NULL DEFAULT current_date,
  -- 'publisher' or 'wikipedia'
  kind     text NOT NULL,
  requests integer NOT NULL DEFAULT 0,
  errors   integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind)
);

CREATE TABLE headline_reactions (
  item_id text NOT NULL REFERENCES headline_items(id) ON DELETE CASCADE,
  voter   text NOT NULL CHECK (voter ~ '^(r:[0-9]{1,18}|d:[a-f0-9]{32})$'),
  value   smallint NOT NULL CHECK (value IN (-1, 1)),
  at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, voter)
);
CREATE INDEX headline_reactions_recent ON headline_reactions (at DESC);

CREATE TABLE headline_reports (
  id          bigserial PRIMARY KEY,
  -- No foreign key: a report outlives the headline (kept 14 days), so its title and link are copied.
  item_id     text NOT NULL CHECK (item_id ~ '^[a-f0-9]{16}$'),
  title       text NOT NULL CHECK (length(title) <= 400),
  url         text NOT NULL CHECK (length(url) <= 1000),
  outlet      text CHECK (outlet IS NULL OR length(outlet) <= 200),
  reason      text NOT NULL CHECK (reason IN ('wrong_country', 'wrong_desk', 'offensive', 'broken_link', 'duplicate', 'other')),
  note        text CHECK (note IS NULL OR length(note) <= 500),
  reporter    text NOT NULL CHECK (length(reporter) <= 40),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dismissed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  handled_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  handled_at  timestamptz,
  UNIQUE (item_id, reporter, reason)
);
CREATE INDEX headline_reports_open ON headline_reports (created_at DESC) WHERE status = 'open';
