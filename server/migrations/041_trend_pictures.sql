-- Pictures for trends (server/src/webtrends/picture.ts): the picture an outlet's own article
-- declares (og:image), for the article a trend's source lists as the reason it is trending. One
-- row per article address, keyed by a hash of it. Only the picture's address is kept (never the
-- file, never the article's text); the reader's browser loads it from the outlet, as with headlines.
-- ok: a picture was found. none: the page was read and declares none. failed / robots / skipped:
-- not read (tried again when next_at passes). A row not looked at for thirty days is of no use:
-- trends move on, and the table is small enough to leave.
CREATE TABLE web_trend_pictures (
  id          text PRIMARY KEY CHECK (length(id) = 32),
  url         text NOT NULL CHECK (length(url) <= 1000),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ok', 'none', 'failed', 'robots', 'skipped')),
  image       text CHECK (image IS NULL OR length(image) <= 1000),
  fetched_at  timestamptz,
  next_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX web_trend_pictures_fetched ON web_trend_pictures (fetched_at);
