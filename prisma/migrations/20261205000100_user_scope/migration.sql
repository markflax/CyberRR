-- CreateTable
CREATE TABLE "UserScopeAssignment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "businessUnitId" TEXT,
    "legalEntityId" TEXT,
    "regionId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserScopeAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserScopeAssignment_organizationId_userId_idx" ON "UserScopeAssignment"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserScopeAssignment_userId_businessUnitId_key" ON "UserScopeAssignment"("userId", "businessUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "UserScopeAssignment_userId_legalEntityId_key" ON "UserScopeAssignment"("userId", "legalEntityId");

-- CreateIndex
CREATE UNIQUE INDEX "UserScopeAssignment_userId_regionId_key" ON "UserScopeAssignment"("userId", "regionId");

-- AddForeignKey
ALTER TABLE "UserScopeAssignment" ADD CONSTRAINT "UserScopeAssignment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserScopeAssignment" ADD CONSTRAINT "UserScopeAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserScopeAssignment" ADD CONSTRAINT "UserScopeAssignment_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserScopeAssignment" ADD CONSTRAINT "UserScopeAssignment_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserScopeAssignment" ADD CONSTRAINT "UserScopeAssignment_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserScopeAssignment" ADD CONSTRAINT "UserScopeAssignment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Exactly one of business unit, legal entity or region is set on every row.
ALTER TABLE "UserScopeAssignment" ADD CONSTRAINT "UserScopeAssignment_one_dimension_check"
  CHECK (num_nonnulls("businessUnitId", "legalEntityId", "regionId") = 1);

-- A scope row, the user it narrows and the unit it names belong to one organization. A row cannot
-- point across organizations even if a caller passes a foreign identifier.
CREATE FUNCTION "UserScopeAssignment_same_organization"() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."userId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'UserScopeAssignment user belongs to another organization' USING ERRCODE = '23514';
  END IF;
  IF NEW."businessUnitId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "BusinessUnit" WHERE "id" = NEW."businessUnitId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'UserScopeAssignment business unit belongs to another organization' USING ERRCODE = '23514';
  END IF;
  IF NEW."legalEntityId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "LegalEntity" WHERE "id" = NEW."legalEntityId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'UserScopeAssignment legal entity belongs to another organization' USING ERRCODE = '23514';
  END IF;
  IF NEW."regionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Region" WHERE "id" = NEW."regionId" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'UserScopeAssignment region belongs to another organization' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "UserScopeAssignment_same_organization_trg"
  BEFORE INSERT OR UPDATE ON "UserScopeAssignment"
  FOR EACH ROW EXECUTE FUNCTION "UserScopeAssignment_same_organization"();

-- Segregation of duties: a person's scope is never set by that person.
ALTER TABLE "UserScopeAssignment" ADD CONSTRAINT "UserScopeAssignment_not_self_check"
  CHECK ("userId" <> "createdById");
