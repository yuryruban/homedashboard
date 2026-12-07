-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "core_session" (
    "id" TEXT NOT NULL,
    "csrf" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "core_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_login_window" (
    "id" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "core_login_window_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_module" (
    "id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,

    CONSTRAINT "core_module_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_preference" (
    "id" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "core_preference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_journal" (
    "id" SERIAL NOT NULL,
    "action" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "core_journal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_outbox" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "owner" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "core_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core_delivery" (
    "eventId" TEXT NOT NULL,
    "subscriber" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "core_delivery_pkey" PRIMARY KEY ("eventId","subscriber")
);

-- CreateTable
CREATE TABLE "example_note" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "example_note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "example_change" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,

    CONSTRAINT "example_change_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "core_session_expiresAt_idx" ON "core_session"("expiresAt");

-- CreateIndex
CREATE INDEX "core_login_window_expiresAt_idx" ON "core_login_window"("expiresAt");

-- CreateIndex
CREATE INDEX "core_outbox_createdAt_idx" ON "core_outbox"("createdAt");

-- CreateIndex
CREATE INDEX "core_delivery_subscriber_done_nextAt_idx" ON "core_delivery"("subscriber", "done", "nextAt");

-- CreateIndex
CREATE INDEX "example_note_updatedAt_idx" ON "example_note"("updatedAt");

-- AddForeignKey
ALTER TABLE "core_delivery" ADD CONSTRAINT "core_delivery_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "core_outbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

