-- Wrong staff passwords, counted per (account, network the attempt came from), so that one
-- outsider guessing at an account pauses only their own network, not the member of staff.
-- `origin` is a salted hash of the network address (auth.ts, loginOrigin), never the address.
-- users.failed_logins / locked_until stay as a much higher ceiling for the account as a whole.
CREATE TABLE login_failures (
  user_id      bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  origin       text NOT NULL,
  fails        integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, origin)
);
