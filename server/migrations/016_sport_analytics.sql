-- Sport analytics (server/src/sport/analytics.ts, history.ts, details.ts). Everything here is kept from
-- answers the engine already fetches, so the analytics cost no extra requests to a provider beyond
-- the two new feed kinds below (football-data.org's whole season and top scorers, a few a day).

-- Two new kinds of feed: every match of the season (results history) and the top scorers.
ALTER TABLE sport_feeds DROP CONSTRAINT IF EXISTS sport_feeds_kind_check;
ALTER TABLE sport_feeds ADD CONSTRAINT sport_feeds_kind_check CHECK (kind IN ('standings', 'fixtures', 'live', 'season', 'scorers'));

-- Every match the engine has seen, one row each, kept up to date: the source for form, home and away
-- splits, head-to-head and position history. `competition` is the board's own id (the setting), so
-- 'football-data' + '39' is the Premier League whatever code the provider uses in its answers.
CREATE TABLE IF NOT EXISTS sport_results (
  provider    text NOT NULL,
  competition text NOT NULL,
  id          text NOT NULL,                       -- the provider's match id
  kickoff     timestamptz NOT NULL,
  round       int,                                 -- matchday, when the provider gives one
  home        text NOT NULL,
  away        text NOT NULL,
  home_score  int,
  away_score  int,
  status      text NOT NULL,                       -- as Match.status: scheduled, live, ht, ft, postponed, cancelled
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, competition, id)
);
CREATE INDEX IF NOT EXISTS sport_results_teams ON sport_results (provider, home, away);
CREATE INDEX IF NOT EXISTS sport_results_comp_kickoff ON sport_results (provider, competition, kickoff);

-- The league table as it stood each day (UTC), the last answer of the day: position over time.
CREATE TABLE IF NOT EXISTS sport_table_snapshots (
  provider    text NOT NULL,
  competition text NOT NULL,
  day         date NOT NULL,
  rows        jsonb NOT NULL,                      -- Standing[] (see sport/providers.ts)
  taken_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, competition, day)
);

-- Match detail (TheSportsDB v2 on a premium key): stats, timeline and line-ups, fetched only for
-- matches in play or just finished in the leagues followed, inside the per-minute allowance.
CREATE TABLE IF NOT EXISTS sport_match_details (
  provider    text NOT NULL,
  match_id    text NOT NULL,
  competition text NOT NULL,
  data        jsonb NOT NULL DEFAULT '{}',         -- { stats, timeline, lineup } (see providers.ts MatchDetail)
  final       boolean NOT NULL DEFAULT false,      -- fetched after full time: never fetched again
  fetched_at  timestamptz,
  next_at     timestamptz NOT NULL DEFAULT now(),
  fails       int NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, match_id)
);
