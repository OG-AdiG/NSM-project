-- CreateEnum
CREATE TYPE "SeenEntityKind" AS ENUM ('SUBMISSION_THREAD', 'SESSION');

-- CreateTable
CREATE TABLE "UserEntitySeen" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "SeenEntityKind" NOT NULL,
    "entityId" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserEntitySeen_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserEntitySeen_userId_kind_idx" ON "UserEntitySeen"("userId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "UserEntitySeen_userId_kind_entityId_key" ON "UserEntitySeen"("userId", "kind", "entityId");

-- AddForeignKey
ALTER TABLE "UserEntitySeen" ADD CONSTRAINT "UserEntitySeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
