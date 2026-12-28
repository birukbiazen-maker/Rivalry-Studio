-- CreateTable
CREATE TABLE "copilot_messages" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromCreator" BOOLEAN NOT NULL,
    "text" TEXT,
    "action" TEXT,
    "clip" INTEGER,
    "notes" JSONB NOT NULL DEFAULT '[]',
    "timelineVersion" INTEGER,
    "before" JSONB,
    "requestKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copilot_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "copilot_messages_projectId_seq_idx" ON "copilot_messages"("projectId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "copilot_messages_projectId_requestKey_key" ON "copilot_messages"("projectId", "requestKey");

-- AddForeignKey
ALTER TABLE "copilot_messages" ADD CONSTRAINT "copilot_messages_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "content_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
