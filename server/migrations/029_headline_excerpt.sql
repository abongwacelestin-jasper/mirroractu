-- A short excerpt of each outlet's article, for the headline's own page (/news/<id>): the opening
-- of the text as GNews sends it, cut at a sentence to at most 800 characters and never more than
-- half the article (server/src/headlines/lists.ts, excerptOf). Shown quoted, credited to the outlet
-- and directly above the link to the full story. NULL: GNews sent no text, or its opening only
-- repeats the description. The article's text itself still has no column and is never kept.
--
-- Headlines stored before this get an excerpt the next time GNews sends them in a list; no request
-- is made to fill them in.
ALTER TABLE headline_items ADD COLUMN excerpt text CHECK (excerpt IS NULL OR length(excerpt) <= 1000);
