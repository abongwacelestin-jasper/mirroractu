-- The second step of staff sign-in: after the right password, a six-digit code is emailed to the
-- member of staff, and the session starts only once it is typed (server/src/staffCode.ts).
-- One row per code. Nothing here can sign anyone in by itself: `token_hash` is the hash of a
-- random token kept in an httpOnly cookie on the browser that gave the password, and `code_hash`
-- is a hash of that token with the code, so a code is useless in any other browser.
CREATE TABLE staff_codes (
  token_hash text PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  text NOT NULL,
  attempts   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX staff_codes_user ON staff_codes (user_id, created_at DESC);
