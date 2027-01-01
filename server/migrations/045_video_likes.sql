-- Likes on the Watch feed (src/pages/WatchPage.tsx): one per reader per video.
--
-- The reader is a signed-in reader's id ("r:12") or a salted hash of a random id kept in their
-- browser ("d:…"), as for headline likes (018); never an address or anything that names them.
-- `origin` is a salted hash of the network address and the day, kept for readers who are not
-- signed in, whose likes count at most once per origin (022). No foreign key: a video is not a row
-- of ours (a broadcaster's videos are replaced at each look), only its YouTube id is kept here.
-- Likes older than thirty days are erased (prune.ts): videos are shown for seven days.
CREATE TABLE video_likes (
  video_id text NOT NULL CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  voter    text NOT NULL CHECK (voter ~ '^(r:[0-9]{1,18}|d:[a-f0-9]{32})$'),
  origin   text CHECK (origin IS NULL OR origin ~ '^[a-f0-9]{24}$'),
  at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (video_id, voter)
);
CREATE INDEX video_likes_recent ON video_likes (at);
