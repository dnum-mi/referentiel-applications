-- AlterTable
ALTER TABLE "ActorType" ADD COLUMN     "roleTypeId" TEXT;

-- CreateTable
CREATE TABLE "RoleType" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "label" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoleType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermissions" (
    "roleTypeId" TEXT NOT NULL,
    "AppRead" BOOLEAN NOT NULL DEFAULT false,
    "AppWrite" BOOLEAN NOT NULL DEFAULT false,
    "AppWritePriority" BOOLEAN NOT NULL DEFAULT false,
    "ActorRead" BOOLEAN NOT NULL DEFAULT false,
    "ActorWrite" BOOLEAN NOT NULL DEFAULT false,
    "ComplianceRead" BOOLEAN NOT NULL DEFAULT false,
    "ComplianceWrite" BOOLEAN NOT NULL DEFAULT false,
    "HostingRead" BOOLEAN NOT NULL DEFAULT false,
    "HostingWrite" BOOLEAN NOT NULL DEFAULT false,
    "MetadataRead" BOOLEAN NOT NULL DEFAULT false,
    "DataRead" BOOLEAN NOT NULL DEFAULT false,
    "DataWrite" BOOLEAN NOT NULL DEFAULT false,
    "TechnologyRead" BOOLEAN NOT NULL DEFAULT false,
    "TechnologyWrite" BOOLEAN NOT NULL DEFAULT false,
    "RelationRead" BOOLEAN NOT NULL DEFAULT false,
    "RelationWrite" BOOLEAN NOT NULL DEFAULT false,
    "LinkRead" BOOLEAN NOT NULL DEFAULT false,
    "LinkWrite" BOOLEAN NOT NULL DEFAULT false,
    "ReportRead" BOOLEAN NOT NULL DEFAULT false,
    "ReportPost" BOOLEAN NOT NULL DEFAULT false,
    "ReportManage" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RolePermissions_pkey" PRIMARY KEY ("roleTypeId")
);

-- CreateIndex
CREATE UNIQUE INDEX "RoleType_code_key" ON "RoleType"("code");

-- CreateIndex
CREATE UNIQUE INDEX "RoleType_code_lower_idx" ON "RoleType"(LOWER("code"));

-- CreateIndex
CREATE INDEX "ActorType_roleTypeId_idx" ON "ActorType"("roleTypeId");

-- AddForeignKey
ALTER TABLE "RolePermissions" ADD CONSTRAINT "RolePermissions_roleTypeId_fkey" FOREIGN KEY ("roleTypeId") REFERENCES "RoleType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActorType" ADD CONSTRAINT "ActorType_roleTypeId_fkey" FOREIGN KEY ("roleTypeId") REFERENCES "RoleType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
