-- Readers' reviews and ratings of MirrorActu itself (the /reviews page; contract: src/live/reviewsApi.ts).
-- Only what readers write is ever stored here: nothing is seeded, and no row is created by the server.
--
-- platform_reviews          One review per reader account (reader_id is unique). A rating from 1 to 5,
--                           optional ratings per aspect (trust, freshness, design, speed), optional text.
--                           status: published (counted and shown), pending (waiting for a moderator:
--                           not counted, shown only to its author), hidden (taken down by staff).
--                           helpful_count is kept on the row for the "most helpful" order.
-- platform_review_helpful   One "helpful" per signed-in reader per review.
-- platform_review_reports   One report per review per reporter ("r:<reader id>" or "v:<daily visitor
--                           hash>"), as for comments (comment_reports).
--
-- All of it goes with the reader's account (ON DELETE CASCADE). New tables only: safe on the live database.

CREATE TABLE platform_reviews (
  id             bigserial PRIMARY KEY,
  reader_id      bigint NOT NULL UNIQUE REFERENCES readers(id) ON DELETE CASCADE,
  rating         smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  aspects        jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(aspects) = 'object'),
  text           text NOT NULL DEFAULT '' CHECK (char_length(text) <= 1000),
  country        text CHECK (country IS NULL OR country ~ '^[A-Z]{2}$'),
  status         text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'pending', 'hidden')),
  -- Why it waits for a moderator (the filter's reasons, new_reader, reported).
  hold_reasons   text[] NOT NULL DEFAULT '{}',
  helpful_count  integer NOT NULL DEFAULT 0 CHECK (helpful_count >= 0),
  report_count   integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  edited_at      timestamptz,
  staff_reply    text CHECK (staff_reply IS NULL OR char_length(staff_reply) <= 1000),
  staff_reply_at timestamptz,
  moderated_at   timestamptz,
  moderated_by   bigint REFERENCES users(id) ON DELETE SET NULL
);
-- The public list: published reviews, in each of its four orders (text first, then the order's own key).
CREATE INDEX platform_reviews_helpful ON platform_reviews ((text <> '') DESC, helpful_count DESC, id DESC) WHERE status = 'published';
CREATE INDEX platform_reviews_newest ON platform_reviews ((text <> '') DESC, id DESC) WHERE status = 'published';
CREATE INDEX platform_reviews_rating ON platform_reviews ((text <> '') DESC, rating DESC, id DESC) WHERE status = 'published';
-- The moderation queue.
CREATE INDEX platform_reviews_status ON platform_reviews (status, id DESC);

CREATE TABLE platform_review_helpful (
  review_id bigint NOT NULL REFERENCES platform_reviews(id) ON DELETE CASCADE,
  reader_id bigint NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, reader_id)
);
CREATE INDEX platform_review_helpful_reader ON platform_review_helpful (reader_id);

CREATE TABLE platform_review_reports (
  review_id  bigint NOT NULL REFERENCES platform_reviews(id) ON DELETE CASCADE,
  reporter   text NOT NULL,
  reason     text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, reporter)
);
