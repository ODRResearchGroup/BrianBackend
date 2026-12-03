/*
  Warnings:

  - You are about to drop the `beacons` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropTable
DROP TABLE "beacons";

-- CreateTable
CREATE TABLE "beacon_config" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "beacons" JSONB NOT NULL,
    "rssiAt1m" DOUBLE PRECISION NOT NULL,
    "exponent" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "beacon_config_pkey" PRIMARY KEY ("id")
);
