-- Discussions under headlines from other outlets (/news/<id>), real reply trees, and comment likes.
--
-- headline_threads  A small copy of a headline (title, link, outlet, time), written when its first
--                   comment is posted. headline_items rows are deleted 14 days after a headline was
--                   last seen in a list; a discussed headline is kept (engine.ts, prune), and if its
--                   row is ever gone this copy still lets /news/<id> show what the discussion is about.
--                   Also says whether its comments are open, closed (shown, no new ones) or off.
-- comments          Now belong to a story OR a headline thread, never both, never neither.
--                   parent_id is the comment answered (any depth); root_id stays the top comment of
--                   the thread, so one query still loads a whole thread.
-- comment_likes     One like per signed-in reader per comment; like_count is kept on the comment for
--                   the "Top" order.
--
-- Safe on the live database: every change is either a new table, a new nullable column, a column
-- with a constant default (no rewrite), dropping NOT NULL, or a CHECK on a small table.

CREATE TABLE headline_threads (
  id           text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{16}$'),
  title        text NOT NULL CHECK (length(title) <= 400),
  url          text NOT NULL CHECK (length(url) <= 1000),
  source_name  text CHECK (source_name IS NULL OR length(source_name) <= 200),
  source_url   text CHECK (source_url IS NULL OR length(source_url) <= 1000),
  published_at timestamptz,
  lang         text CHECK (lang IS NULL OR length(lang) <= 12),
  country      text CHECK (country IS NULL OR length(country) <= 3),
  comments     text NOT NULL DEFAULT 'open' CHECK (comments IN ('open', 'closed', 'off')),
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE comments ALTER COLUMN story_id DROP NOT NULL;
ALTER TABLE comments ADD COLUMN headline_id text REFERENCES headline_threads(id) ON DELETE CASCADE CHECK (headline_id IS NULL OR headline_id ~ '^[a-f0-9]{16}$');
ALTER TABLE comments ADD CONSTRAINT comments_one_target CHECK (num_nonnulls(story_id, headline_id) = 1);
ALTER TABLE comments ADD COLUMN like_count integer NOT NULL DEFAULT 0 CHECK (like_count >= 0);

CREATE INDEX comments_headline ON comments (headline_id, status, created_at) WHERE headline_id IS NOT NULL;
CREATE INDEX comments_parent ON comments (parent_id) WHERE parent_id IS NOT NULL;
-- "Active discussions": the newest published comments across the site.
CREATE INDEX comments_published_recent ON comments (created_at DESC) WHERE status = 'published';

CREATE TABLE comment_likes (
  comment_id bigint NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  reader_id  bigint NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, reader_id)
);
CREATE INDEX comment_likes_reader ON comment_likes (reader_id);
