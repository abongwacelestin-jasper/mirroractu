-- Flights: honest coverage. Tracking receivers do not reach every airport (Kigali often shows
-- nothing), so each airport remembers when anything was last seen there. After a long silence the
-- page says so and offers the nearest airport that does have data (server/src/flights/engine.ts).
ALTER TABLE flight_airports
  -- First good look at this airport's sky.
  ADD COLUMN watched_since timestamptz,
  -- Last time an aircraft was seen within ~150 km, or a departure or arrival was recorded.
  ADD COLUMN seen_at timestamptz,
  -- Good looks in a row that saw nothing at all.
  ADD COLUMN empty_looks int NOT NULL DEFAULT 0,
  -- A neighbour of a silent airport, looked at a few times to learn whether it has data.
  ADD COLUMN probe_at timestamptz;

UPDATE flight_airports a SET
  watched_since = a.states_at,
  seen_at = nullif(greatest(
    coalesce((SELECT max(m.at) FROM flight_movements m WHERE m.airport = a.icao AND m.at <= now()), '-infinity'),
    CASE WHEN a.states_at IS NOT NULL AND jsonb_typeof(a.overhead) = 'array' AND jsonb_array_length(a.overhead) > 0 THEN a.states_at ELSE '-infinity' END
  ), '-infinity');
