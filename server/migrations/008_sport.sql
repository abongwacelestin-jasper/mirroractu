-- Live sport (server/src/sport). Everything the scoreboard shows is read from these tables; readers
-- never cause a request to a data provider. Only the engine writes here.

-- One row per thing fetched: a league table, a window of fixtures, or the matches in play.
CREATE TABLE sport_feeds (
  provider    text NOT NULL,                       -- 'apisports-football', 'apisports-basketball', 'football-data'
  kind        text NOT NULL CHECK (kind IN ('standings', 'fixtures', 'live')),
  competition text NOT NULL,                       -- the provider's own id: '39', '12', 'PL'; '*' for a live feed covering several
  name        text,                                -- the competition's name as the provider gives it
  data        jsonb NOT NULL DEFAULT '[]',         -- normalised Standing[] or Match[] (see sport/providers.ts)
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'ok', 'empty', 'error', 'unsupported')),
  fetched_at  timestamptz,                         -- last good answer
  changed_at  timestamptz,                         -- last answer that differed from the one before
  next_at     timestamptz NOT NULL DEFAULT now(),
  fails       int NOT NULL DEFAULT 0,
  last_error  text,
  PRIMARY KEY (provider, kind, competition)
);

-- Requests per provider per UTC day, for the daily allowance (API-Sports' free plan: 100 a day per sport).
CREATE TABLE sport_usage (
  provider  text NOT NULL,
  day       date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  requests  int NOT NULL DEFAULT 0,
  errors    int NOT NULL DEFAULT 0,
  limited   int NOT NULL DEFAULT 0,
  remaining int,                                   -- what the provider last said was left today, if it says
  PRIMARY KEY (provider, day)
);

-- A provider that said "slow down" or "no more today" is paused as a whole, and stays paused across restarts.
CREATE TABLE sport_providers (
  provider     text PRIMARY KEY,
  paused_until timestamptz,
  pause_s      int NOT NULL DEFAULT 0,
  reason       text
);
