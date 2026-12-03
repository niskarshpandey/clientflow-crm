BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "InvitationRole" AS ENUM ('SUB_ADMIN', 'USER');

-- CreateTable
CREATE TABLE "WorkspaceInvitation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "InvitationRole" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invitedById" TEXT NOT NULL,
    "acceptedById" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceInvitation_tokenHash_key" ON "WorkspaceInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "WorkspaceInvitation_workspaceId_status_createdAt_idx" ON "WorkspaceInvitation"("workspaceId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "WorkspaceInvitation_workspaceId_email_status_idx" ON "WorkspaceInvitation"("workspaceId", "email", "status");

-- CreateIndex
CREATE INDEX "WorkspaceInvitation_status_expiresAt_idx" ON "WorkspaceInvitation"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "WorkspaceInvitation_invitedById_idx" ON "WorkspaceInvitation"("invitedById");

-- CreateIndex
CREATE INDEX "WorkspaceInvitation_acceptedById_idx" ON "WorkspaceInvitation"("acceptedById");

-- AddForeignKey
ALTER TABLE "WorkspaceInvitation" ADD CONSTRAINT "WorkspaceInvitation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceInvitation" ADD CONSTRAINT "WorkspaceInvitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceInvitation" ADD CONSTRAINT "WorkspaceInvitation_acceptedById_fkey" FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Only one pending invitation per workspace and email.
CREATE UNIQUE INDEX "WorkspaceInvitation_pending_email_key"
ON "WorkspaceInvitation" ("workspaceId", "email")
WHERE "status" = 'PENDING';

-- Require normalized email addresses.
ALTER TABLE "WorkspaceInvitation"
ADD CONSTRAINT "WorkspaceInvitation_email_check"
CHECK (
    "email" = LOWER(BTRIM("email"))
    AND CHAR_LENGTH("email") BETWEEN 1 AND 254
);

-- Require valid SHA-256 token hashes.
ALTER TABLE "WorkspaceInvitation"
ADD CONSTRAINT "WorkspaceInvitation_token_hash_check"
CHECK (
    "tokenHash" ~ '^[a-f0-9]{64}$'
);

-- Expiry must follow creation.
ALTER TABLE "WorkspaceInvitation"
ADD CONSTRAINT "WorkspaceInvitation_expiry_check"
CHECK (
    "expiresAt" > "createdAt"
);

-- Enforce lifecycle consistency.
ALTER TABLE "WorkspaceInvitation"
ADD CONSTRAINT "WorkspaceInvitation_lifecycle_check"
CHECK (
    (
        "status" IN ('PENDING', 'EXPIRED')
        AND "acceptedById" IS NULL
        AND "acceptedAt" IS NULL
        AND "cancelledAt" IS NULL
    )
    OR
    (
        "status" = 'ACCEPTED'
        AND "acceptedById" IS NOT NULL
        AND "acceptedAt" IS NOT NULL
        AND "acceptedAt" >= "createdAt"
        AND "acceptedAt" < "expiresAt"
        AND "cancelledAt" IS NULL
    )
    OR
    (
        "status" = 'CANCELLED'
        AND "acceptedById" IS NULL
        AND "acceptedAt" IS NULL
        AND "cancelledAt" IS NOT NULL
        AND "cancelledAt" >= "createdAt"
    )
);

COMMIT;
