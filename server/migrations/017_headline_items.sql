-- Headlines from around the web: one row per headline, so each has a page of its own on the site
-- (/news/<id>) that keeps working after the lists it came from have moved on. Kept 14 days after
-- it was last seen in a list (server/src/headlines/engine.ts), then deleted.
--
-- Stored: the outlet's title, link, name and address, time, language, its own short description
-- (trimmed to about 400 characters), its picture as a link to the outlet's own file (shown only
-- with HEADLINES_IMAGES), the country, and the lists it appeared in. There is deliberately no
-- column for the article's text: GNews's `content` is never kept.
CREATE TABLE headline_items (
  id           text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{16}$'),
  url          text NOT NULL,
  title        text NOT NULL,
  description  text CHECK (description IS NULL OR length(description) <= 600),
  image        text,
  source_name  text,
  source_url   text,
  published_at timestamptz,
  lang         text,
  country      text,
  -- The lists it was seen in, first one first ('desk:africa', 'ed:RW').
  lists        text[] NOT NULL DEFAULT '{}',
  first_seen   timestamptz NOT NULL DEFAULT now(),
  last_seen    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX headline_items_last_seen ON headline_items (last_seen);
CREATE INDEX headline_items_published ON headline_items (published_at DESC);
