-- Add materialized search_vector column for full-text search
-- Replaces inline to_tsvector() computation in every search query with a
-- pre-computed, GIN-indexed tsvector. The trigger keeps it current on every
-- INSERT or UPDATE, so search reads are always index-only scans.

ALTER TABLE "public_profiles"
  ADD COLUMN "search_vector" tsvector;

-- Backfill existing rows
UPDATE "public_profiles"
SET "search_vector" = to_tsvector(
  'simple',
  concat_ws(' ',
    "displayName",
    "tagline",
    "searchText",
    "handle"
  )
);

-- Trigger function: recompute search_vector whenever the indexed columns change
CREATE OR REPLACE FUNCTION public_profiles_search_vector_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."search_vector" := to_tsvector(
    'simple',
    concat_ws(' ',
      NEW."displayName",
      NEW."tagline",
      NEW."searchText",
      NEW."handle"
    )
  );
  RETURN NEW;
END;
$$;

-- Fire before every INSERT and UPDATE so the column is always populated
CREATE TRIGGER public_profiles_search_vector_trigger
BEFORE INSERT OR UPDATE OF "displayName", "tagline", "searchText", "handle"
ON "public_profiles"
FOR EACH ROW EXECUTE FUNCTION public_profiles_search_vector_update();

-- GIN index — allows index-only bitmap scans for @@ queries
CREATE INDEX "public_profiles_search_vector_gin_idx"
  ON "public_profiles"
  USING GIN ("search_vector");
