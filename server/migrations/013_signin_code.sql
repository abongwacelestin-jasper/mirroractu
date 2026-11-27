-- A 6-digit code in the sign-in email, for readers whose email app opens links in its own
-- browser: they type the code where they asked for it instead. Only a hash is stored, and a
-- code allows a few tries.
ALTER TABLE reader_tokens ADD COLUMN code_hash text;
ALTER TABLE reader_tokens ADD COLUMN code_attempts int NOT NULL DEFAULT 0;
