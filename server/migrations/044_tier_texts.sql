-- The risk tiers' texts shown in each story's editorial record. The stored ones said who must
-- approve a story ("May publish automatically after checks", "An editor approves before
-- publishing", "A named editor must sign off"), which the site has never enforced: the tier is a
-- label an editor gives a story for how sensitive its subject is. The texts now say only that
-- (the same defaults as TIERS in src/data/index.ts). Only a row still holding the old wording is
-- changed, so texts an editor has since rewritten are left alone.
UPDATE content
SET data = '{"low": ["Low", "Routine data."], "medium": ["Medium", "General news."], "high": ["High", "A sensitive subject."]}'::jsonb,
    updated_at = now()
WHERE key = 'tiers'
  AND (data::text LIKE '%publish automatically%' OR data::text LIKE '%approves before publishing%' OR data::text LIKE '%must sign off%');
