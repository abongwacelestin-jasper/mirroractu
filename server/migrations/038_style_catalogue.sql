-- The Beauty desk's ingredient pages and the style desks' museum-object pages (server/src/style).
-- Real records only, each kept as its source gave it.

-- Every ingredient the engine has read from Open Beauty Facts: its record (name, functions,
-- registry numbers), how many products list it and when that was counted, Wikipedia's summary
-- when it is checkably the same substance, and a few products that list it.
CREATE TABLE style_ingredients (
  id text PRIMARY KEY,
  data jsonb NOT NULL,
  data_at timestamptz NOT NULL DEFAULT now(),
  products int NOT NULL DEFAULT 0,
  counted_at timestamptz NOT NULL DEFAULT now(),
  wiki jsonb,
  wiki_at timestamptz,
  examples jsonb,
  examples_at timestamptz
);
CREATE INDEX style_ingredients_products ON style_ingredients (products DESC);

-- Every museum object a shelf has shown, with the museum's whole record, so an object's page
-- still opens after its shelf has been drawn again.
CREATE TABLE style_objects (
  id int PRIMARY KEY,
  desk text NOT NULL,
  data jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
