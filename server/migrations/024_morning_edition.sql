-- The morning email, sent by itself (server/src/mail/schedule.ts, MORNING_EDITION=true).
--
-- One row per edition (a country code, or 'INT') per local day. Inserting the row is the claim:
-- only the instance whose INSERT goes through sends that edition, so restarts and several API
-- instances never send it twice. A send that stopped half way (the instance died) is picked up
-- again once its heartbeat is old, and goes only to readers not yet marked as sent that day.
CREATE TABLE morning_editions (
  edition      text NOT NULL,
  day          date NOT NULL,
  zone         text NOT NULL,
  status       text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed', 'skipped')),
  subject      text,
  own_stories  integer NOT NULL DEFAULT 0,
  outside      integer NOT NULL DEFAULT 0,
  recipients   integer NOT NULL DEFAULT 0,
  delivered    integer NOT NULL DEFAULT 0,
  failed       integer NOT NULL DEFAULT 0,
  note         text,
  claimed_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  PRIMARY KEY (edition, day)
);
CREATE INDEX morning_editions_day ON morning_editions (day DESC);

-- The local day this reader last got the automatic morning email: never twice in one day, even if
-- they change edition or a send is resumed.
ALTER TABLE subscribers ADD COLUMN morning_sent_on date;
