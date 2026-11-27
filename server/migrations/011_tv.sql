-- TV listings, "On TV tonight" (server/src/tv). Fetched from TVmaze by one background job, only when
-- TV_LISTINGS=on; readers are served from this table and never cause a request to TVmaze.

-- One row per country edition, local date and kind of schedule.
CREATE TABLE tv_listings (
  country     text NOT NULL,                       -- ISO 3166-1 alpha-2 edition code: 'GB', 'ZA'
  day         date NOT NULL,                       -- the date in that country's own time zone
  kind        text NOT NULL CHECK (kind IN ('broadcast', 'web')),
  data        jsonb NOT NULL DEFAULT '[]',         -- normalised Listing[] for the whole day (see tv/tvmaze.ts)
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'ok', 'empty', 'error')),
  fetched_at  timestamptz,                         -- last answer from TVmaze (with listings or empty)
  next_at     timestamptz NOT NULL DEFAULT now(),
  fails       int NOT NULL DEFAULT 0,
  last_error  text,
  PRIMARY KEY (country, day, kind)
);
CREATE INDEX tv_listings_next ON tv_listings (next_at);
