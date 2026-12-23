-- The live Flights page (server/src/flights). Real data only: positions and flights from OpenSky
-- Network, fares from a configured fare provider. Nothing here is a timetable.

-- One row per airport the site lists: what was last seen around it, and when to ask again.
CREATE TABLE flight_airports (
  icao text PRIMARY KEY,
  -- A reader opened this airport's board: it is fetched while someone is looking.
  wanted_at timestamptz,
  -- Aircraft within ~150 km at the last good fetch (the contract's Aircraft[]), and when.
  overhead jsonb,
  states_at timestamptz,
  states_next_at timestamptz NOT NULL DEFAULT now(),
  -- Last good /flights/departure + /flights/arrival fetch.
  flights_at timestamptz,
  flights_next_at timestamptz NOT NULL DEFAULT now(),
  fails int NOT NULL DEFAULT 0,
  last_error text
);

-- Departures and arrivals seen at an airport. 'opensky-flights': OpenSky's own flights for the
-- airport (first_seen is OpenSky's, to update a flight in place when its other end becomes known).
-- 'observed': read by us from live positions near the airport; the other end is unknown.
-- Kept about ten days (the page shows the last 12 hours and aggregates the last 7 days).
CREATE TABLE flight_movements (
  id bigserial PRIMARY KEY,
  airport text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('departure', 'arrival')),
  icao24 text NOT NULL,
  callsign text NOT NULL DEFAULT '',
  other text,
  at timestamptz NOT NULL,
  source text NOT NULL CHECK (source IN ('opensky-flights', 'observed')),
  first_seen bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX flight_movements_flight ON flight_movements (airport, kind, icao24, first_seen) WHERE first_seen IS NOT NULL;
CREATE INDEX flight_movements_recent ON flight_movements (airport, at DESC);
CREATE INDEX flight_movements_at ON flight_movements (at);

-- Cheapest fares from an airport (IATA), as the fare provider gave them, kept a few hours.
CREATE TABLE flight_fares (
  origin text PRIMARY KEY,
  provider text NOT NULL,
  fares jsonb NOT NULL DEFAULT '[]'::jsonb,
  fetched_at timestamptz,
  next_at timestamptz NOT NULL DEFAULT now(),
  last_error text
);
