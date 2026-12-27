-- The Video desk (server/src/video): the latest uploads of the news broadcasters we list, read
-- from the YouTube Data API and played in YouTube's own embedded player.

-- One row per broadcaster's YouTube channel: what YouTube last said about the channel (its name,
-- picture and uploads playlist) and its latest videos (title, time, length, live state, picture
-- address: only what the site shows). Each look replaces the row's videos, so a video the
-- broadcaster removed is gone at the next look. YouTube's terms allow API data to be kept thirty
-- days at most without being refreshed: a row not refreshed for thirty days is deleted (prune.ts).
CREATE TABLE video_channels (
  id text PRIMARY KEY,
  title text,
  avatar text,
  uploads text,
  meta_at timestamptz,
  items jsonb,
  fetched_at timestamptz,
  next_at timestamptz NOT NULL DEFAULT now(),
  fails int NOT NULL DEFAULT 0,
  last_error text
);
