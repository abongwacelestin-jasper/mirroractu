-- "Headlines from around the web" (server/src/headlines): other outlets' headlines from GNews,
-- shown on the site as links to the original articles, labelled as not our reporting. One row per
-- list: an edition ('ed:RW', 'ed:INT') or a desk ('desk:business'). Only what the panel shows is
-- kept: title, link, source, time and language. Never the article's text or its pictures.
CREATE TABLE headline_lists (
  key        text PRIMARY KEY,
  items      jsonb NOT NULL DEFAULT '[]',
  status     text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'ok', 'empty', 'error')),
  fetched_at timestamptz,
  next_at    timestamptz NOT NULL DEFAULT now(),
  interval_s integer NOT NULL DEFAULT 0,
  fails      integer NOT NULL DEFAULT 0,
  last_error text,
  -- When a reader last asked for this list: lists people are looking at are refreshed first.
  wanted_at  timestamptz
);
CREATE INDEX headline_lists_due ON headline_lists (next_at);

-- Requests are counted in leads_usage under 'gnews:headlines', next to the leads' 'gnews', so
-- both stay inside the one GNews account's daily quota (server/src/leads/usage.ts). The engine's
-- own pause (when GNews asks it to slow down) is kept in leads_state under the same name.
