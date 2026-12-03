-- G7: global search. A generated full-text vector on each searchable table, with a GIN index.
-- The vector holds the identifier and title (weight A) and the descriptive text a reader of the
-- record sees on its page (weight B). Punctuation is turned into spaces before parsing, so the
-- parts of an identifier such as CYB-2026-0001, a host name or an address are separate words that
-- a prefix query can match. The 'simple' configuration does no stemming and has no stop words,
-- so identifiers and names in any language match as typed. Additive: no existing column changes.

-- A search document from primary and secondary text. IMMUTABLE so a generated column can use it.
CREATE FUNCTION "search_document"(primary_text TEXT, secondary_text TEXT) RETURNS tsvector
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT setweight(to_tsvector('simple'::regconfig, regexp_replace(coalesce(primary_text, ''), '[^[:alnum:]]+', ' ', 'g')), 'A')
      || setweight(to_tsvector('simple'::regconfig, regexp_replace(coalesce(secondary_text, ''), '[^[:alnum:]]+', ' ', 'g')), 'B')
$$;

-- Risk
ALTER TABLE "Risk" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS ("search_document"(coalesce("riskNumber", '') || ' ' || coalesce("title", ''), coalesce("executiveSummary", '') || ' ' || coalesce("riskStatement", '') || ' ' || coalesce("description", ''))) STORED;
CREATE INDEX "Risk_searchVector_idx" ON "Risk" USING GIN ("searchVector");

-- Exception
ALTER TABLE "Exception" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS ("search_document"(coalesce("exceptionNumber", '') || ' ' || coalesce("title", ''), coalesce("description", ''))) STORED;
CREATE INDEX "Exception_searchVector_idx" ON "Exception" USING GIN ("searchVector");

-- Control
ALTER TABLE "Control" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS ("search_document"(coalesce("controlCode", '') || ' ' || coalesce("name", ''), coalesce("description", '') || ' ' || coalesce("objective", ''))) STORED;
CREATE INDEX "Control_searchVector_idx" ON "Control" USING GIN ("searchVector");

-- PolicyDocument
ALTER TABLE "PolicyDocument" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS ("search_document"(coalesce("policyNumber", '') || ' ' || coalesce("title", ''), NULL)) STORED;
CREATE INDEX "PolicyDocument_searchVector_idx" ON "PolicyDocument" USING GIN ("searchVector");

-- Evidence
ALTER TABLE "Evidence" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS ("search_document"(coalesce("evidenceNumber", '') || ' ' || coalesce("title", ''), coalesce("description", '') || ' ' || coalesce("sourceSystem", ''))) STORED;
CREATE INDEX "Evidence_searchVector_idx" ON "Evidence" USING GIN ("searchVector");

-- Asset
ALTER TABLE "Asset" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS ("search_document"(coalesce("assetNumber", '') || ' ' || coalesce("name", ''), coalesce("description", ''))) STORED;
CREATE INDEX "Asset_searchVector_idx" ON "Asset" USING GIN ("searchVector");

-- BusinessProcess
ALTER TABLE "BusinessProcess" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS ("search_document"(coalesce("processNumber", '') || ' ' || coalesce("name", ''), coalesce("description", ''))) STORED;
CREATE INDEX "BusinessProcess_searchVector_idx" ON "BusinessProcess" USING GIN ("searchVector");
