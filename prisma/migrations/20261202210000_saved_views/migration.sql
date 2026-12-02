-- Personal saved register views (backlog item 8).
-- Table generated with `prisma migrate diff --from-schema ... --to-schema prisma/schema.prisma --script`;
-- the constraints and the unique index below are written by hand.

-- CreateTable
CREATE TABLE "SavedView" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavedView_organizationId_userId_idx" ON "SavedView"("organizationId", "userId");

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A view needs a real name and a filter object. Names are unique per user ignoring case.
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_name_not_blank"
  CHECK (length(btrim("name")) > 0 AND length("name") <= 80);

ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_query_is_object"
  CHECK (jsonb_typeof("query") = 'object');

CREATE UNIQUE INDEX "SavedView_userId_lower_name_key" ON "SavedView"("userId", lower("name"));
