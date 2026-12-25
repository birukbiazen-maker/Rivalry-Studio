
-- CreateTable
CREATE TABLE "script_ratings" (
    "jobId" TEXT NOT NULL,
    "liked" BOOLEAN NOT NULL,
    "reasons" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "script_ratings_pkey" PRIMARY KEY ("jobId")
);

-- CreateTable
CREATE TABLE "script_check_runs" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "isDevelopment" BOOLEAN NOT NULL DEFAULT false,
    "casesVersion" INTEGER NOT NULL,
    "items" JSONB NOT NULL,
    "judgeProvider" TEXT,
    "judgeModel" TEXT,
    "judgeIsDevelopment" BOOLEAN NOT NULL DEFAULT false,
    "judgeTrust" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "script_check_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "script_check_runs_label_key" ON "script_check_runs"("label");

-- CreateIndex
CREATE INDEX "script_check_runs_createdAt_idx" ON "script_check_runs"("createdAt");

-- AddForeignKey
ALTER TABLE "script_ratings" ADD CONSTRAINT "script_ratings_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "generation_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

