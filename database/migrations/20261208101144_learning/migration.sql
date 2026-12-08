-- CreateTable
CREATE TABLE "learning_deck" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "learning_deck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_deck_settings" (
    "deckId" UUID NOT NULL,
    "shuffle" BOOLEAN NOT NULL DEFAULT true,
    "flashLimit" INTEGER,
    "memoryLimit" INTEGER,
    "keyboard" TEXT NOT NULL DEFAULT 'ru',

    CONSTRAINT "learning_deck_settings_pkey" PRIMARY KEY ("deckId")
);

-- CreateTable
CREATE TABLE "learning_card" (
    "id" UUID NOT NULL,
    "deckId" UUID NOT NULL,
    "term" TEXT NOT NULL,
    "definition" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "learning_card_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_progress" (
    "cardId" UUID NOT NULL,
    "stage" INTEGER NOT NULL,
    "dueDay" VARCHAR(10),
    "lastAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "learning_progress_pkey" PRIMARY KEY ("cardId")
);

-- CreateTable
CREATE TABLE "learning_session" (
    "id" UUID NOT NULL,
    "deckId" UUID NOT NULL,
    "mode" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "cardCount" INTEGER NOT NULL,
    "snapshot" JSONB,
    "state" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "abandonedAt" TIMESTAMP(3),

    CONSTRAINT "learning_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_attempt" (
    "sessionId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "cardId" UUID NOT NULL,
    "exercise" INTEGER NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "firstAttempt" BOOLEAN NOT NULL,
    "correctAnswer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learning_attempt_pkey" PRIMARY KEY ("sessionId","sequence")
);

-- CreateTable
CREATE TABLE "learning_review" (
    "sessionId" UUID NOT NULL,
    "cardId" UUID NOT NULL,
    "fromStage" INTEGER NOT NULL,
    "toStage" INTEGER NOT NULL,
    "hadError" BOOLEAN NOT NULL,
    "dueDay" VARCHAR(10),
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "learning_review_pkey" PRIMARY KEY ("sessionId","cardId")
);

-- CreateIndex
CREATE INDEX "learning_card_deckId_position_idx" ON "learning_card"("deckId", "position");

-- CreateIndex
CREATE INDEX "learning_session_deckId_mode_completedAt_idx" ON "learning_session"("deckId", "mode", "completedAt");

-- CreateIndex
CREATE INDEX "learning_attempt_cardId_createdAt_idx" ON "learning_attempt"("cardId", "createdAt");

-- CreateIndex
CREATE INDEX "learning_review_cardId_createdAt_idx" ON "learning_review"("cardId", "createdAt");

-- AddForeignKey
ALTER TABLE "learning_deck_settings" ADD CONSTRAINT "learning_deck_settings_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "learning_deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_card" ADD CONSTRAINT "learning_card_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "learning_deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_progress" ADD CONSTRAINT "learning_progress_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "learning_card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_session" ADD CONSTRAINT "learning_session_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "learning_deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_attempt" ADD CONSTRAINT "learning_attempt_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "learning_session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_review" ADD CONSTRAINT "learning_review_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "learning_session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_review" ADD CONSTRAINT "learning_review_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "learning_card"("id") ON DELETE CASCADE ON UPDATE CASCADE;
