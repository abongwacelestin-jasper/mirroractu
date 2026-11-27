-- News leads for editors (server/src/leads). Staff only: nothing here is ever shown to readers,
-- published, or copied into a story. Only what an editor needs to decide whether to report a
-- story themselves is kept: a title, a short description (300 characters at most), who published
-- it and where. Never the article's full text.

CREATE TABLE leads (
  id            bigserial PRIMARY KEY,
  provider      text NOT NULL DEFAULT 'newsdata',
  article_id    text,                              -- the provider's id for the article
  link_hash     text NOT NULL,                     -- sha256 of the normalised link, so the same article from two queries is one lead
  title         text NOT NULL,
  description   text CHECK (description IS NULL OR char_length(description) <= 300),
  source_id     text,
  source_name   text,
  source_url    text,
  link          text NOT NULL,
  published_at  timestamptz,
  countries     text[] NOT NULL DEFAULT '{}',      -- ISO codes, upper case: {RW, KE}
  categories    text[] NOT NULL DEFAULT '{}',      -- the provider's own words: {business, politics}
  language      text,                              -- 'en', 'fr'
  desk          text NOT NULL DEFAULT 'world' CHECK (desk IN ('world', 'africa', 'business', 'tech', 'climate', 'health', 'culture', 'sport')),
  status        text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'following', 'dismissed')),
  claimed_by    bigint REFERENCES users(id) ON DELETE SET NULL,
  notes         text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  found_at      timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  status_at     timestamptz                         -- when the status last changed
);
CREATE UNIQUE INDEX leads_link_hash ON leads (link_hash);
CREATE UNIQUE INDEX leads_article ON leads (provider, article_id) WHERE article_id IS NOT NULL;
CREATE INDEX leads_status_time ON leads (status, coalesce(published_at, found_at) DESC);

-- Requests per provider per UTC day, for the daily allowance (NewsData.io free plan: about 200 credits a day).
CREATE TABLE leads_usage (
  provider  text NOT NULL,
  day       date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  requests  int NOT NULL DEFAULT 0,
  errors    int NOT NULL DEFAULT 0,
  found     int NOT NULL DEFAULT 0,                -- new leads stored that day
  PRIMARY KEY (provider, day)
);

-- What the engine knows between restarts: where it is in its round of queries, when it last
-- fetched, the last problem, and any pause the provider asked for.
CREATE TABLE leads_state (
  provider      text PRIMARY KEY,
  cursor        int NOT NULL DEFAULT 0,
  last_fetch_at timestamptz,
  last_ok_at    timestamptz,
  last_error    text,
  last_error_at timestamptz,
  paused_until  timestamptz,
  pause_s       int NOT NULL DEFAULT 0,
  next_round_at timestamptz NOT NULL DEFAULT now()
);
