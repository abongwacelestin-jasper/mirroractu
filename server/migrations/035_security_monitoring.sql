-- Security monitoring (server/src/security): what was refused, who signed in from where, which
-- networks are blocked, and which alerts went out.

-- Refusals and sign-in events, counted per (hour, kind, route, network): one row however many
-- requests an attacker sends, so an attack cannot fill the table. `network` is never a full
-- address: an IPv4 address's /24 (203.0.113.0/24), an IPv6 address's /64, or 'other' once an hour
-- has more distinct networks than the recorder keeps apart (events.ts, HOUR_KEYS_MAX).
-- Rows go after 30 days (prune.ts).
CREATE TABLE security_events (
  hour     timestamptz NOT NULL,
  kind     text NOT NULL,
  route    text NOT NULL DEFAULT '',
  network  text NOT NULL DEFAULT '',
  country  text,
  count    integer NOT NULL DEFAULT 0,
  first_at timestamptz NOT NULL DEFAULT now(),
  last_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hour, kind, route, network)
);
CREATE INDEX security_events_kind_hour ON security_events (kind, hour DESC);

-- Networks an administrator blocked. `network` is one IPv4 address, an IPv4 /24 or an IPv6 /64.
-- scope 'writes': requests that change something are refused (and reading is slowed);
-- scope 'all': every request is refused. expires_at NULL: until removed.
CREATE TABLE security_blocks (
  id         bigserial PRIMARY KEY,
  network    text NOT NULL,
  scope      text NOT NULL DEFAULT 'writes' CHECK (scope IN ('writes', 'all')),
  note       text NOT NULL DEFAULT '',
  country    text,
  created_by bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  removed_at timestamptz,
  removed_by bigint REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX security_blocks_live ON security_blocks (network) WHERE removed_at IS NULL;
CREATE INDEX security_blocks_created ON security_blocks (created_at DESC);

-- Alerts raised. `key` is what an alert is throttled by (the kind, or the kind and its subject,
-- e.g. "budget:gnews:80"); `slot` is the throttle window it fell in, so two API instances that
-- notice the same thing at the same moment cannot both send. No addresses, no secrets.
CREATE TABLE security_alerts (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  kind       text NOT NULL,
  key        text NOT NULL,
  slot       bigint NOT NULL,
  title      text NOT NULL,
  detail     jsonb,
  mailed     boolean NOT NULL DEFAULT false,
  recipients integer NOT NULL DEFAULT 0,
  UNIQUE (key, slot)
);
CREATE INDEX security_alerts_at ON security_alerts (at DESC);

-- What each member of staff has signed in from before, to notice a new device or a new country.
-- kind 'device': value is a browser and system such as "Chrome on macOS" (no version, no address);
-- kind 'country': value is a two-letter country code.
CREATE TABLE staff_signin_seen (
  user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('device', 'country')),
  value      text NOT NULL,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, value)
);
