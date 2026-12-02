-- Soft-delete sesji (archiwum admina)
ALTER TABLE "TattooSession" ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE INDEX "TattooSession_deletedAt_idx" ON "TattooSession"("deletedAt");

-- Archiwalne nie zajmują slotu w EXCLUDE
ALTER TABLE "TattooSession" DROP CONSTRAINT IF EXISTS "TattooSession_no_overlap_per_artist";

ALTER TABLE "TattooSession"
  ADD CONSTRAINT "TattooSession_no_overlap_per_artist"
  EXCLUDE USING gist (
    "artistId" WITH =,
    tsrange("startsAt", "endsAt", '[)') WITH &&
  )
  WHERE ("status" IN ('AWAITING_DEPOSIT', 'CONFIRMED') AND "deletedAt" IS NULL);
