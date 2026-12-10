-- Remove the sample stories from the live site, by the owner's decision.
--
-- The live database still held seven stories that were sample content, not MirrorActu reporting:
-- six filed through the dashboard while the site was being set up, and "s-epl", loaded by the old
-- sample seed (server/src/seed.ts, which can no longer run in production). They are removed here
-- by id, with everything that hangs off them. Nothing else is touched.
--
--   stories      the seven ids below, whoever last edited them.
--   comments     cascade from stories (ON DELETE CASCADE), and with them comment_reports and
--                comment_likes (cascade from comments). Nothing to do by hand.
--   wire_items   items pointing at one of the seven (story_id has no foreign key, so by hand), and
--                the twelve wire items the old seed wrote, matched word for word and only when
--                filed by nobody (created_by IS NULL); an editor's item with the same words stays.
--   content.viz  the graphics of the seven (s-epl's Premier League bar chart).
--   content      the sample edition sets the old seed wrote (agenda, key figures, Premier League
--                and NBA tables, topics, Brief, front page), only when never saved from the
--                dashboard (no 'content.updated' audit entry), the same rule as purgeSample.
--
-- Kept on purpose: readership events (analytics; every report joins them to stories, so they no
-- longer show), newsletters already sent (a record of what went out) and the audit log.
--
-- Safe to run on a database without these rows: every statement only deletes what matches.

CREATE TEMP TABLE sample_story_ids (id text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO sample_story_ids (id) VALUES
  ('s-cop31-climate-talks-mwr9my6a'),
  ('s-mexican-forces-capture-mwracm4k'),
  ('s-poland-says-russian-mwrayeam'),
  ('s-cop31-talks-go-mwq07r1t'),
  ('s-poland-says-russian-mwpgledn'),
  ('s-russia-hits-three-mwpz9uxi'),
  ('s-epl');

-- The wire: the seven stories' items, then the old seed's items.
DELETE FROM wire_items WHERE story_id IN (SELECT id FROM sample_story_ids);
DELETE FROM wire_items WHERE created_by IS NULL AND text IN (
  'COP31: finance working group resumes after overnight session in Antalya.',
  'CAF Women’s Champions League final kicks off in Suez.',
  'New Zealand Electoral Commission confirms special-vote count is on schedule for 27 November.',
  'Brent crude feed still stale: last provider update 6 November.',
  'AFCON 2027 qualifiers: 12 of 48 matchday-four fixtures completed.',
  'WHO situation report on DR Congo cholera due Tuesday.',
  'US court sets hearing date in AI impersonation fraud case.',
  'Godzilla Minus Zero holds the North American top spot on Saturday estimates.',
  'South Africa: final local-election turnout confirmed at 52%.',
  'Premier League snapshot refreshed after ten matches: Arsenal lead on 27 points.',
  'AGOA: access for Rwanda and South Africa still due to end on 1 January.',
  'Blue Origin: next New Glenn launch now listed for 2027.'
);

-- Their graphics.
UPDATE content SET data = data - ARRAY(SELECT id FROM sample_story_ids), updated_at = now()
 WHERE key = 'viz' AND jsonb_typeof(data) = 'object' AND data ?| ARRAY(SELECT id FROM sample_story_ids);
DELETE FROM content WHERE key = 'viz' AND data = '{}'::jsonb;

-- The sample edition sets, unless someone has saved them from the dashboard.
DELETE FROM content c
 WHERE c.key IN ('agenda', 'keyFigures', 'epl', 'nba', 'searchTopics', 'trendTopics', 'brief', 'frontPage')
   AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.action = 'content.updated' AND a.target = c.key);

-- The stories themselves (comments, their reports and likes go with them).
DELETE FROM stories WHERE id IN (SELECT id FROM sample_story_ids);

