-- The whole text of an outlet's article, for the reading view on the headline's own page
-- (/news/<id>) and for listening. Only for outlets whose permission to show their articles in full
-- the site holds and has listed in HEADLINES_FULL_TEXT_SOURCES (server/src/config.ts): GNews sends
-- the text on paid plans, but its terms give no rights in it (gnews.io/terms 3.3, 5.2), so for
-- every other outlet this stays NULL and the page shows the short excerpt as before.
--
-- Plain text, paragraphs separated by a blank line, exactly as GNews sent it (never fetched from
-- the outlet's own pages). NULL too when GNews sent the text cut short. Kept
-- HEADLINES_FULL_TEXT_DAYS days after the headline was last seen in a list, then set back to NULL
-- by the hourly housekeeping (server/src/prune.ts): the row itself stays, so the page still opens
-- with its excerpt. Emptied at once for every outlet when the list of outlets is emptied.
ALTER TABLE headline_items ADD COLUMN body text CHECK (body IS NULL OR length(body) <= 60000);
CREATE INDEX headline_items_body_seen ON headline_items (last_seen) WHERE body IS NOT NULL;
