-- CreateTable
CREATE TABLE "mashup_formats" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "recipe" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mashup_formats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mashup_formats_ownerId_createdAt_idx" ON "mashup_formats"("ownerId", "createdAt");

-- AddForeignKey
ALTER TABLE "mashup_formats" ADD CONSTRAINT "mashup_formats_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
