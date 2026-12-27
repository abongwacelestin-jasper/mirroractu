-- Flights: which tracking source the positions around an airport last came from (OpenSky Network,
-- or adsb.lol when OpenSky could not be reached), so the board credits the right one. And an index
-- for finding one flight by its callsign (the flight search and each flight's own view).
ALTER TABLE flight_airports ADD COLUMN IF NOT EXISTS states_source text;
CREATE INDEX IF NOT EXISTS flight_movements_callsign ON flight_movements (callsign, at DESC) WHERE callsign <> '';

-- The timetable for an airport from a schedule provider (AeroDataBox, when a key is set): its
-- departures and arrivals with scheduled and revised times, status, gate and terminal, as the
-- provider gave them. The last good one is kept until a newer one replaces it.
CREATE TABLE IF NOT EXISTS flight_timetables (
  icao text PRIMARY KEY,
  provider text NOT NULL,
  board jsonb NOT NULL DEFAULT '{"departures":[],"arrivals":[]}'::jsonb,
  fetched_at timestamptz,
  next_at timestamptz NOT NULL DEFAULT now(),
  fails int NOT NULL DEFAULT 0,
  last_error text
);

-- Finding flights by what a reader typed: the callsign in upper case, by prefix and exactly.
CREATE INDEX IF NOT EXISTS flight_movements_callsign_upper ON flight_movements (upper(callsign) text_pattern_ops) WHERE callsign <> '';
CREATE INDEX IF NOT EXISTS flight_movements_callsign_exact ON flight_movements (upper(btrim(callsign)), at DESC) WHERE callsign <> '';
