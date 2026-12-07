-- CreateTable
CREATE TABLE "tasks_write_lock" (
    "id" INTEGER NOT NULL,

    CONSTRAINT "tasks_write_lock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks_item" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "statusId" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "listId" UUID,
    "tagIds" UUID[],
    "startAt" TIMESTAMPTZ(3),
    "dueAt" TIMESTAMPTZ(3),
    "duration" INTEGER,
    "parentId" UUID,
    "details" JSONB NOT NULL,
    "recurrenceAnchorAt" TIMESTAMPTZ(3),
    "occurrenceAt" TIMESTAMPTZ(3),
    "nextAt" TIMESTAMPTZ(3),
    "predecessorId" UUID,
    "successorId" UUID,
    "position" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "tasks_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks_reminder" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "dueAt" TIMESTAMPTZ(3) NOT NULL,
    "deliveredAt" TIMESTAMPTZ(3),
    "readAt" TIMESTAMPTZ(3),

    CONSTRAINT "tasks_reminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks_attachment" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "complete" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tasks_attachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tasks_item_predecessorId_key" ON "tasks_item"("predecessorId");

-- CreateIndex
CREATE INDEX "tasks_item_position_idx" ON "tasks_item"("position");

-- CreateIndex
CREATE INDEX "tasks_item_statusId_archivedAt_idx" ON "tasks_item"("statusId", "archivedAt");

-- CreateIndex
CREATE INDEX "tasks_item_listId_archivedAt_idx" ON "tasks_item"("listId", "archivedAt");

-- CreateIndex
CREATE INDEX "tasks_item_tagIds_idx" ON "tasks_item" USING GIN ("tagIds");

-- CreateIndex
CREATE INDEX "tasks_item_startAt_idx" ON "tasks_item"("startAt");

-- CreateIndex
CREATE INDEX "tasks_item_dueAt_idx" ON "tasks_item"("dueAt");

-- CreateIndex
CREATE INDEX "tasks_item_completedAt_idx" ON "tasks_item"("completedAt");

-- CreateIndex
CREATE INDEX "tasks_item_nextAt_idx" ON "tasks_item"("nextAt");

-- CreateIndex
CREATE INDEX "tasks_item_parentId_idx" ON "tasks_item"("parentId");

-- CreateIndex
CREATE INDEX "tasks_reminder_deliveredAt_dueAt_idx" ON "tasks_reminder"("deliveredAt", "dueAt");

-- CreateIndex
CREATE INDEX "tasks_reminder_readAt_deliveredAt_idx" ON "tasks_reminder"("readAt", "deliveredAt");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_reminder_taskId_ruleId_dueAt_key" ON "tasks_reminder"("taskId", "ruleId", "dueAt");

-- CreateIndex
CREATE INDEX "tasks_attachment_taskId_complete_idx" ON "tasks_attachment"("taskId", "complete");

-- CreateIndex
CREATE INDEX "tasks_attachment_complete_updatedAt_idx" ON "tasks_attachment"("complete", "updatedAt");

-- AddForeignKey
ALTER TABLE "tasks_item" ADD CONSTRAINT "tasks_item_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "tasks_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks_reminder" ADD CONSTRAINT "tasks_reminder_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks_attachment" ADD CONSTRAINT "tasks_attachment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
