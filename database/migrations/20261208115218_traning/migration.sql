-- CreateTable
CREATE TABLE "traning_exercise" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "payload" JSONB NOT NULL,

    CONSTRAINT "traning_exercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "traning_template" (
    "id" UUID NOT NULL,
    "payload" JSONB NOT NULL,

    CONSTRAINT "traning_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "traning_workout" (
    "id" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB NOT NULL,

    CONSTRAINT "traning_workout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "traning_result" (
    "workoutId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "payload" JSONB NOT NULL,

    CONSTRAINT "traning_result_pkey" PRIMARY KEY ("workoutId","itemId")
);

-- CreateTable
CREATE TABLE "traning_set" (
    "workoutId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "reps" INTEGER NOT NULL,
    "weight" DOUBLE PRECISION,

    CONSTRAINT "traning_set_pkey" PRIMARY KEY ("workoutId","itemId","position")
);

-- CreateTable
CREATE TABLE "traning_measurement" (
    "id" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "calculated" JSONB NOT NULL,

    CONSTRAINT "traning_measurement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "traning_notice" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "label" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "traning_notice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "traning_upload" (
    "id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "traning_upload_pkey" PRIMARY KEY ("id","position")
);

-- CreateIndex
CREATE UNIQUE INDEX "traning_exercise_key_key" ON "traning_exercise"("key");

-- CreateIndex
CREATE INDEX "traning_workout_startsAt_idx" ON "traning_workout"("startsAt");

-- CreateIndex
CREATE INDEX "traning_workout_status_endsAt_idx" ON "traning_workout"("status", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "traning_measurement_day_key" ON "traning_measurement"("day");

-- CreateIndex
CREATE INDEX "traning_notice_createdAt_idx" ON "traning_notice"("createdAt");

-- CreateIndex
CREATE INDEX "traning_upload_createdAt_idx" ON "traning_upload"("createdAt");

-- AddForeignKey
ALTER TABLE "traning_result" ADD CONSTRAINT "traning_result_workoutId_fkey" FOREIGN KEY ("workoutId") REFERENCES "traning_workout"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "traning_set" ADD CONSTRAINT "traning_set_workoutId_itemId_fkey" FOREIGN KEY ("workoutId", "itemId") REFERENCES "traning_result"("workoutId", "itemId") ON DELETE CASCADE ON UPDATE CASCADE;
