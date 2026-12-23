-- A signed-in reader's habits, kept with the account so a new phone or a cleared browser starts
-- where the old one left off.
--
-- reader_state   One row per reader and kind. `data` is a small versioned JSON document whose
--                shape and joining rules are in src/lib/readerState.ts:
--                  saved      our stories they saved          follows   desks they follow
--                  headlines  headlines they saved            tuning    what For you has learned
--                  streak     days in a row on For you
--                Written only by the reader's own browser while signed in. Sent in their account
--                export and deleted with the account.
CREATE TABLE reader_state (
  reader_id   bigint NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind ~ '^[a-z]{2,20}$'),
  data        jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (reader_id, kind)
);
