ALTER TABLE "example_note" ADD COLUMN "calendarDay" VARCHAR(10);
CREATE INDEX "example_note_calendarDay_idx" ON "example_note"("calendarDay");

ALTER TABLE "tasks_item" ADD COLUMN "allDay" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "learning_plan" (
    "id" UUID NOT NULL,
    "deckId" UUID NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "learning_plan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "learning_plan_deckId_day_key" ON "learning_plan"("deckId", "day");
CREATE INDEX "learning_plan_day_idx" ON "learning_plan"("day");
ALTER TABLE "learning_plan" ADD CONSTRAINT "learning_plan_deckId_fkey"
    FOREIGN KEY ("deckId") REFERENCES "learning_deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "learning_session" ADD COLUMN "planId" UUID;
CREATE INDEX "learning_session_planId_idx" ON "learning_session"("planId");
ALTER TABLE "learning_session" ADD CONSTRAINT "learning_session_planId_fkey"
    FOREIGN KEY ("planId") REFERENCES "learning_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "learning_review" ADD COLUMN "scheduledDay" VARCHAR(10);
CREATE INDEX "learning_review_scheduledDay_idx" ON "learning_review"("scheduledDay");
