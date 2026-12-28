-- Club pages (server/src/sport/club.ts, stats.ts): one more kind of feed, the clubs of a competition
-- as the provider describes them (ground, year founded, coach and squad where it lists them). One
-- request a day per competition; stored like every other feed, read only from what is stored.
ALTER TABLE sport_feeds DROP CONSTRAINT IF EXISTS sport_feeds_kind_check;
ALTER TABLE sport_feeds ADD CONSTRAINT sport_feeds_kind_check CHECK (kind IN ('standings', 'fixtures', 'live', 'season', 'scorers', 'teams'));
