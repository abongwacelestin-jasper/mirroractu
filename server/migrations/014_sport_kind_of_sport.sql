-- Live sport from TheSportsDB (server/src/sport/providers.ts): one provider, many sports. Each feed
-- now records the sport its answer said ('football', 'basketball', 'ice-hockey'…), so the board
-- can lay out each competition's table the right way. Null for providers of a single sport.
ALTER TABLE sport_feeds ADD COLUMN IF NOT EXISTS sport text;
