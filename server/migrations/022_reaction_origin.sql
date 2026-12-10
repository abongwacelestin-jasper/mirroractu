-- Likes and dislikes from readers who are not signed in are keyed by an id their browser makes
-- up, so one address could cast any number of them. `origin` is a salted hash of the network
-- address and the day (never the address itself), kept for those votes only: counts and "Most
-- liked" take every signed-in reader's vote, and at most one vote of each kind per origin.
-- Votes made before this have no origin and count one each, as before.
ALTER TABLE headline_reactions ADD COLUMN IF NOT EXISTS origin text CHECK (origin IS NULL OR origin ~ '^[a-f0-9]{24}$');
