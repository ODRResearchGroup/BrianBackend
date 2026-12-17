-- AlterTable
ALTER TABLE "annotations" ADD COLUMN     "sensorRecordId" TEXT;

-- CreateTable
CREATE TABLE "sensor_records" (
    "id" TEXT NOT NULL,
    "walkId" TEXT,
    "title" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "deviceName" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "accuracyM" DOUBLE PRECISION,
    "readings" JSONB NOT NULL DEFAULT '{}',
    "deltas" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "sensor_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "walk_samples" (
    "id" TEXT NOT NULL,
    "walkId" TEXT NOT NULL,
    "deviceName" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "accuracyM" DOUBLE PRECISION,
    "posXM" DOUBLE PRECISION,
    "posYM" DOUBLE PRECISION,
    "positionSource" TEXT,
    "environment" TEXT,
    "readings" JSONB NOT NULL DEFAULT '{}',
    "beaconRssi" JSONB,

    CONSTRAINT "walk_samples_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "annotations_sensorRecordId_idx" ON "annotations"("sensorRecordId");

-- CreateIndex
CREATE INDEX "sensor_records_walkId_idx" ON "sensor_records"("walkId");

-- CreateIndex
CREATE INDEX "sensor_records_recordedAt_idx" ON "sensor_records"("recordedAt");

-- CreateIndex
CREATE INDEX "walk_samples_walkId_recordedAt_idx" ON "walk_samples"("walkId", "recordedAt");
