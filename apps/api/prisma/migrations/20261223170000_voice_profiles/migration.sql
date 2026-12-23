-- A creator's own saved voice (Settings, My voice): consent, recordings and the voice service's id.
-- CreateEnum
CREATE TYPE "VoiceProfileStatus" AS ENUM ('PENDING', 'READY', 'FAILED', 'REMOVING');

-- CreateTable
CREATE TABLE "voice_profiles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "activeUserId" TEXT,
    "status" "VoiceProfileStatus" NOT NULL DEFAULT 'PENDING',
    "provider" TEXT NOT NULL,
    "language" "Language" NOT NULL,
    "speakerName" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "consentText" TEXT NOT NULL,
    "consentAssetId" TEXT,
    "sampleAssetId" TEXT,
    "externalVoiceId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "voice_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "voice_profiles_activeUserId_key" ON "voice_profiles"("activeUserId");

-- CreateIndex
CREATE UNIQUE INDEX "voice_profiles_consentAssetId_key" ON "voice_profiles"("consentAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "voice_profiles_sampleAssetId_key" ON "voice_profiles"("sampleAssetId");

-- CreateIndex
CREATE INDEX "voice_profiles_userId_idx" ON "voice_profiles"("userId");

-- CreateIndex
CREATE INDEX "voice_profiles_status_idx" ON "voice_profiles"("status");

-- AddForeignKey
ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_consentAssetId_fkey" FOREIGN KEY ("consentAssetId") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_sampleAssetId_fkey" FOREIGN KEY ("sampleAssetId") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

