BEGIN;

ALTER TABLE "User"
ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

CREATE TABLE "EmailVerificationToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailVerificationToken_pkey"
        PRIMARY KEY ("id"),

    CONSTRAINT "EmailVerificationToken_email_check"
        CHECK (
            char_length("email") BETWEEN 1 AND 254
            AND "email" = lower(btrim("email"))
        ),

    CONSTRAINT "EmailVerificationToken_hash_check"
        CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),

    CONSTRAINT "EmailVerificationToken_expiry_check"
        CHECK ("expiresAt" > "createdAt")
);

CREATE UNIQUE INDEX "EmailVerificationToken_userId_key"
ON "EmailVerificationToken"("userId");

CREATE UNIQUE INDEX "EmailVerificationToken_tokenHash_key"
ON "EmailVerificationToken"("tokenHash");

CREATE INDEX "EmailVerificationToken_expiresAt_idx"
ON "EmailVerificationToken"("expiresAt");

ALTER TABLE "EmailVerificationToken"
ADD CONSTRAINT "EmailVerificationToken_userId_fkey"
FOREIGN KEY ("userId")
REFERENCES "User"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

COMMIT;
