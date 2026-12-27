-- The Lifestyle, Fashion and Beauty desks' open-data sections (server/src/style). Real records
-- only: objects from The Met's Open Access collection, ingredients from Open Beauty Facts.

-- One row per shelf ('archive:fashion', 'archive:lifestyle', 'archive:beauty', 'ingredients'):
-- the last good selection, and when to draw the next. A failed fetch never empties a shelf.
CREATE TABLE style_shelves (
  key text PRIMARY KEY,
  data jsonb,
  fetched_at timestamptz,
  next_at timestamptz NOT NULL DEFAULT now(),
  fails int NOT NULL DEFAULT 0,
  last_error text
);
