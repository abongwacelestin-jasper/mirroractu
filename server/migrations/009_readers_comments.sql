-- Reader accounts (passwordless, by emailed link), comments on stories, and their moderation.
-- Reader accounts are separate from staff (users) and from the morning email (subscribers).

CREATE TABLE readers (
  id                bigserial PRIMARY KEY,
  email             text NOT NULL UNIQUE,
  display_name      text,
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'muted', 'banned')),
  muted_until       timestamptz,
  trust             text NOT NULL DEFAULT 'new' CHECK (trust IN ('new', 'trusted')),
  approved_count    integer NOT NULL DEFAULT 0,
  rejected_count    integer NOT NULL DEFAULT 0,
  -- What the reader agreed to, and when: the terms and guidelines version, and being 18 or over.
  terms_version     text,
  terms_accepted_at timestamptz,
  age_confirmed_at  timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  last_seen_at      timestamptz
);
CREATE UNIQUE INDEX readers_name_ci ON readers (lower(display_name)) WHERE display_name IS NOT NULL;

-- Sign-in links. Only a SHA-256 hash of the token is kept; each works once, for 15 minutes.
CREATE TABLE reader_tokens (
  token_hash    text PRIMARY KEY,
  email         text NOT NULL,
  next_path     text,
  terms_version text,
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reader_tokens_email ON reader_tokens (email, created_at DESC);

-- Reader sessions. Only a hash of the session token is kept, as for staff.
CREATE TABLE reader_sessions (
  token_hash text PRIMARY KEY,
  reader_id  bigint NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  user_agent text
);
CREATE INDEX reader_sessions_reader ON reader_sessions (reader_id);

-- Readers a reader has chosen not to see.
CREATE TABLE reader_blocks (
  reader_id  bigint NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  blocked_id bigint NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  PRIMARY KEY (reader_id, blocked_id)
);

-- Per story: comments open, closed (shown but no new ones) or off (not shown).
ALTER TABLE stories ADD COLUMN comments text NOT NULL DEFAULT 'open' CHECK (comments IN ('open', 'closed', 'off'));

CREATE TABLE comments (
  id              bigserial PRIMARY KEY,
  story_id        text NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  parent_id       bigint REFERENCES comments(id) ON DELETE CASCADE,
  root_id         bigint REFERENCES comments(id) ON DELETE CASCADE,
  reader_id       bigint REFERENCES readers(id) ON DELETE SET NULL,
  body            text NOT NULL CHECK (char_length(body) BETWEEN 2 AND 2000),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'rejected', 'removed', 'deleted')),
  hold_reasons    text[] NOT NULL DEFAULT '{}',
  report_count    integer NOT NULL DEFAULT 0,
  -- A keyed hash of the address it was posted from, for spotting abuse. Cleared after 90 days.
  ip_hash         text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  edited_at       timestamptz,
  moderated_at    timestamptz,
  moderated_by    bigint REFERENCES users(id) ON DELETE SET NULL,
  -- The statement of reasons given to the author when a comment is rejected or removed.
  moderation_note text,
  appeal          text,
  appealed_at     timestamptz
);
CREATE INDEX comments_story ON comments (story_id, status, created_at);
CREATE INDEX comments_reader ON comments (reader_id, created_at DESC);
CREATE INDEX comments_root ON comments (root_id) WHERE root_id IS NOT NULL;
CREATE INDEX comments_pending ON comments (created_at) WHERE status = 'pending';

-- One report per comment per reporter ("r:<reader id>" or "v:<daily visitor hash>").
CREATE TABLE comment_reports (
  comment_id bigint NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  reporter   text NOT NULL,
  reason     text NOT NULL CHECK (reason IN ('spam', 'abuse', 'hate', 'harassment', 'misinformation', 'illegal', 'other')),
  note       text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, reporter)
);

-- Words and phrases the newsroom adds to the built-in filter.
CREATE TABLE moderation_terms (
  term     text PRIMARY KEY,
  action   text NOT NULL CHECK (action IN ('hold', 'reject')),
  added_by bigint REFERENCES users(id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now()
);
