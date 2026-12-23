-- The "For you" timeline and reader polls.
--
-- headline_items_timeline  The timeline reads headlines newest first by their time (the outlet's,
--                          or when we first saw it) and id, a page at a time from a cursor.
-- polls                    'pulse': the automatic daily poll on the day's most-discussed headline
--                          (fixed question and answers, server/src/polls/service.ts). 'editor':
--                          written by staff in the dashboard. Written by people, never generated.
-- poll_votes               One vote per voter per poll; voting again changes it. `voter` is the
--                          same as headline_reactions': a signed-in reader (r:<id>) or a salted hash
--                          of the browser's own random id (d:<hash>), never the id itself or an
--                          address. `origin` (anonymous votes only) is the salted, daily hash of the
--                          network address used to count such votes once per origin.
CREATE INDEX headline_items_timeline ON headline_items ((coalesce(published_at, first_seen)) DESC, id DESC);

CREATE TABLE polls (
  id          serial PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('pulse', 'editor')),
  question    text NOT NULL CHECK (length(question) BETWEEN 1 AND 200),
  options     jsonb NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 4),
  about_kind  text CHECK (about_kind IS NULL OR about_kind IN ('headline', 'story')),
  about_id    text,
  about_title text,
  country     text CHECK (country IS NULL OR country ~ '^[A-Z]{2,3}$'),
  opens_at    timestamptz NOT NULL DEFAULT now(),
  closes_at   timestamptz NOT NULL,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (closes_at > opens_at),
  CHECK ((about_kind IS NULL) = (about_id IS NULL))
);
CREATE INDEX polls_open ON polls (closes_at DESC, opens_at);
-- One daily pulse poll per UTC day, whichever instance gets there first.
CREATE UNIQUE INDEX polls_pulse_day ON polls (((opens_at AT TIME ZONE 'UTC')::date)) WHERE kind = 'pulse';

CREATE TABLE poll_votes (
  poll_id integer NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  voter   text NOT NULL CHECK (voter ~ '^(r:[0-9]{1,18}|d:[a-f0-9]{32})$'),
  option  smallint NOT NULL CHECK (option BETWEEN 0 AND 3),
  at      timestamptz NOT NULL DEFAULT now(),
  origin  text CHECK (origin IS NULL OR origin ~ '^[a-f0-9]{24}$'),
  PRIMARY KEY (poll_id, voter)
);
