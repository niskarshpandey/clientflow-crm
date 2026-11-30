BEGIN;

-- CreateEnum
CREATE TYPE "WorkspaceRole" AS ENUM ('ADMIN', 'SUB_ADMIN', 'USER');

-- CreateTable
CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspaceMember" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "WorkspaceRole" NOT NULL DEFAULT 'USER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_slug_key" ON "Workspace"("slug");

-- CreateIndex
CREATE INDEX "WorkspaceMember_userId_idx" ON "WorkspaceMember"("userId");

-- CreateIndex
CREATE INDEX "WorkspaceMember_workspaceId_role_idx" ON "WorkspaceMember"("workspaceId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceMember_workspaceId_userId_key" ON "WorkspaceMember"("workspaceId", "userId");

-- AddForeignKey
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Create one personal workspace for every existing user
INSERT INTO "Workspace" (
    "id",
    "name",
    "slug",
    "createdAt",
    "updatedAt"
)
SELECT
    gen_random_uuid()::text,
    COALESCE(
        NULLIF(BTRIM(bp."companyName"), ''),
        u."name" || '''s Workspace'
    ),
    'personal-' || u."id",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "User" u
LEFT JOIN "BusinessProfile" bp
    ON bp."userId" = u."id";

-- Assign each existing user as their workspace administrator
INSERT INTO "WorkspaceMember" (
    "id",
    "workspaceId",
    "userId",
    "role",
    "createdAt",
    "updatedAt"
)
SELECT
    gen_random_uuid()::text,
    w."id",
    u."id",
    'ADMIN'::"WorkspaceRole",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "User" u
JOIN "Workspace" w
    ON w."slug" = 'personal-' || u."id";

-- Verify that every existing user has a personal workspace
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "User" u
        WHERE NOT EXISTS (
            SELECT 1
            FROM "WorkspaceMember" wm
            JOIN "Workspace" w
                ON w."id" = wm."workspaceId"
            WHERE wm."userId" = u."id"
              AND wm."role" = 'ADMIN'
              AND w."slug" = 'personal-' || u."id"
        )
    ) THEN
        RAISE EXCEPTION 'Workspace backfill verification failed';
    END IF;
END $$;

COMMIT;
