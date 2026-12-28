-- Squads from TheSportsDB (server/src/sport/squads.ts), for the club pages of its competitions (the NBA).
-- A squad is one request per team, so it is fetched slowly (each team about once a week) and under a
-- hard cap of 30 requests per UTC day, counted here so that no two API instances can overshoot it.

-- One row per team of a followed TheSportsDB competition: its squad as last fetched, when, and when to try again.
CREATE TABLE IF NOT EXISTS sport_squads (
  provider    text NOT NULL,
  competition text NOT NULL,
  team        text NOT NULL,                       -- the name the table and the matches use
  team_id     text NOT NULL,                       -- the provider's own id for the team
  players     jsonb NOT NULL DEFAULT '[]',         -- Player[]: name, position, nationality, born (see sport/providers.ts)
  fetched_at  timestamptz,                         -- last good answer; null until the first
  next_at     timestamptz NOT NULL DEFAULT now(),
  fails       int NOT NULL DEFAULT 0,
  last_error  text,
  opened_at   timestamptz,                         -- when a reader last opened this club's page: those are refreshed first
  PRIMARY KEY (provider, competition, team)
);

-- Squad requests per UTC day: every attempt, failures included. The limit is applied in the statement
-- that counts (squads.ts); the CHECK is the last line of defence: the database refuses a 31st.
-- `stopped`: the provider answered "too many requests" (or refused the key): no more squad requests today.
CREATE TABLE IF NOT EXISTS sport_squad_days (
  day      date PRIMARY KEY,
  requests int NOT NULL DEFAULT 0 CHECK (requests <= 30),
  errors   int NOT NULL DEFAULT 0,
  stopped  boolean NOT NULL DEFAULT false,
  reason   text
);
