-- Weather (server/src/weather). One row per country edition's city, holding the latest forecast
-- from MET Norway, normalised. Readers never cause a request to MET: the site reads only this
-- table, and only the engine writes here.
CREATE TABLE weather_locations (
  country       text PRIMARY KEY,                  -- the edition, ISO 3166-1 alpha-2: 'RW'
  city          text NOT NULL,
  lat           numeric(7, 4) NOT NULL,            -- MET asks for at most 4 decimals
  lon           numeric(7, 4) NOT NULL,
  data          jsonb,                             -- normalised forecast (see weather/met.ts → Forecast); null until the first answer
  status        text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'ok', 'error')),
  fetched_at    timestamptz,                       -- last good answer (a 200, or a 304 confirming the one we have)
  changed_at    timestamptz,                       -- last answer that differed from the one before
  expires_at    timestamptz,                       -- MET's Expires header: never asked again before this
  last_modified text,                              -- MET's Last-Modified header, sent back as If-Modified-Since
  next_at       timestamptz NOT NULL DEFAULT now(),
  fails         int NOT NULL DEFAULT 0,
  last_error    text
);
