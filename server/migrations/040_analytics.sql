-- Analytics: a little more on each readership event, and small daily totals that outlive the
-- 90 days the events themselves are kept. Still only for readers who allowed "Readership
-- measurement", still with no IP address, and still nothing that follows one reader about.
--
-- New on an event (all optional; older pages in a reader's cache simply do not send them):
--   engaged   'time' events: the seconds the page was on screen AND the reader was doing something
--             (scrolling, pressing, typing) in the last half minute. `value` stays the seconds on screen.
--   depth     'time' events: how far down the page the reader got, as 25, 50, 75 or 100 (per cent).
--   gap       first page of a visit: the days since this browser's previous visit (0 = earlier
--             today, capped at 400), or -1 for a first visit. The browser works it out from a date
--             it keeps itself; the server never sees an id that links two visits. It is what lets
--             "unique visitors" be counted over a week or a month without following anyone.
--   cohort    first page of a visit: the Monday of the week of this browser's first visit, for
--             "how many of that week's new readers came back". A week, shared by everyone who
--             first came that week: not an id.
--   campaign, medium   first page of a visit: utm_campaign and utm_medium from a tagged link.
--
-- A new kind of event, 'action': something a reader did, named from a fixed list (label), e.g.
-- 'listen-start', 'newsletter', 'poll-vote'. Never free text.
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS engaged  integer,
  ADD COLUMN IF NOT EXISTS depth    smallint,
  ADD COLUMN IF NOT EXISTS gap      smallint,
  ADD COLUMN IF NOT EXISTS cohort   date,
  ADD COLUMN IF NOT EXISTS campaign text,
  ADD COLUMN IF NOT EXISTS medium   text;

-- One row per day, per way of cutting the day (dim) and per value (key): 'all'/'all' for the
-- day's totals, 'country'/'RW', 'device'/'phone', 'page'/'/world', 'action'/'share' and so on.
-- Written by the hourly housekeeping (server/src/analytics/queries.ts, rollupDay). Counts only:
-- no visit codes, no reader codes.
CREATE TABLE IF NOT EXISTS analytics_daily (
  day            date    NOT NULL,
  dim            text    NOT NULL,
  key            text    NOT NULL,
  visits         integer NOT NULL DEFAULT 0,
  uniques        integer NOT NULL DEFAULT 0,
  new_visitors   integer NOT NULL DEFAULT 0,
  pageviews      integer NOT NULL DEFAULT 0,
  engaged_visits integer NOT NULL DEFAULT 0,
  seconds        bigint  NOT NULL DEFAULT 0,
  n              integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, dim, key)
);
CREATE INDEX IF NOT EXISTS analytics_daily_dim ON analytics_daily (dim, day);

-- Per day, how many visits began with each gap (-1 a first visit, -2 visits from pages that did
-- not send a gap, counted by the daily reader code). Unique visitors over any stretch of days are
-- added up from this: a visit counts if the browser's previous visit was before the stretch began.
CREATE TABLE IF NOT EXISTS analytics_gaps (
  day    date     NOT NULL,
  gap    smallint NOT NULL,
  visits integer  NOT NULL,
  PRIMARY KEY (day, gap)
);

-- Per first-visit week (cohort) and day: visitors from that cohort making their first visit of
-- the calendar week on that day. Summed by week it gives "of the readers who first came in week
-- X, how many were back in week X+1, X+2…".
CREATE TABLE IF NOT EXISTS analytics_cohorts (
  cohort   date    NOT NULL,
  day      date    NOT NULL,
  visitors integer NOT NULL,
  PRIMARY KEY (cohort, day)
);

-- The first day each newer measurement was seen, so the dashboard can say "collecting since"
-- instead of showing zeros for days before it existed.
CREATE TABLE IF NOT EXISTS analytics_since (
  metric text PRIMARY KEY,
  day    date NOT NULL
);
