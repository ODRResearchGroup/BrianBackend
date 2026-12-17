import { Prisma } from "@prisma/client";
import prisma from "./prisma.js";
import { mediaKeyFromLink } from "./mediaKeys.js";
import { deleteMediaObjects } from "./r2.js";
import type { SensorRecordRow, WalkSampleRow } from "./sensorPoints.js";

const WRITE_CHUNK_SIZE = 500;

export type DeletionCounts = {
  sensorRecords: number;
  walkSamples: number;
  annotations: number;
  mediaObjects: number;
};

function chunk<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size));
  }
  return groups;
}

function walkSampleData(row: WalkSampleRow): Prisma.WalkSampleCreateManyInput {
  return {
    ...row,
    readings: row.readings,
    beaconRssi: row.beaconRssi ?? Prisma.JsonNull,
  };
}

function sensorRecordData(
  row: SensorRecordRow,
): Prisma.SensorRecordCreateManyInput {
  return { ...row, readings: row.readings, deltas: row.deltas };
}

export async function saveWalkSamples(rows: WalkSampleRow[]): Promise<number> {
  let written = 0;
  for (const group of chunk(rows, WRITE_CHUNK_SIZE)) {
    const result = await prisma.walkSample.createMany({
      data: group.map(walkSampleData),
      skipDuplicates: true,
    });
    written += result.count;
  }
  return written;
}

export async function saveSensorRecords(
  rows: SensorRecordRow[],
): Promise<number> {
  let written = 0;
  for (const group of chunk(rows, WRITE_CHUNK_SIZE)) {
    const result = await prisma.sensorRecord.createMany({
      data: group.map(sensorRecordData),
      skipDuplicates: true,
    });
    written += result.count;
  }
  return written;
}

export async function upsertWalkSample(row: WalkSampleRow): Promise<void> {
  const data = walkSampleData(row);
  await prisma.walkSample.upsert({
    where: { id: row.id },
    create: data,
    update: data,
  });
}

export async function upsertSensorRecord(row: SensorRecordRow): Promise<void> {
  const data = sensorRecordData(row);
  await prisma.sensorRecord.upsert({
    where: { id: row.id },
    create: data,
    update: data,
  });
}

async function removeRecords(args: {
  sensorRecordIds: string[];
  walkSampleWhere: Prisma.WalkSampleWhereInput;
  annotationWhere: Prisma.AnnotationWhereInput;
}): Promise<DeletionCounts> {
  const annotations = await prisma.annotation.findMany({
    where: args.annotationWhere,
    select: { id: true, photo: true, audio: true },
  });

  const mediaKeys = annotations.flatMap((annotation) => [
    mediaKeyFromLink(annotation.photo),
    mediaKeyFromLink(annotation.audio),
  ]);
  const presentKeys = mediaKeys.filter((key): key is string => key !== null);
  await deleteMediaObjects(presentKeys);

  const [annotationResult, sensorResult, sampleResult] =
    await prisma.$transaction([
      prisma.annotation.deleteMany({
        where: { id: { in: annotations.map((annotation) => annotation.id) } },
      }),
      prisma.sensorRecord.deleteMany({
        where: { id: { in: args.sensorRecordIds } },
      }),
      prisma.walkSample.deleteMany({ where: args.walkSampleWhere }),
    ]);

  return {
    sensorRecords: sensorResult.count,
    walkSamples: sampleResult.count,
    annotations: annotationResult.count,
    mediaObjects: presentKeys.length,
  };
}

export async function deleteSensorRecordCascade(
  id: string,
): Promise<DeletionCounts> {
  return removeRecords({
    sensorRecordIds: [id],
    walkSampleWhere: { id },
    annotationWhere: { sensorRecordId: id },
  });
}

export async function deleteWalkCascade(
  walkId: string,
): Promise<DeletionCounts> {
  const fingerprints = await prisma.sensorRecord.findMany({
    where: { walkId },
    select: { id: true },
  });
  const fingerprintIds = fingerprints.map((record) => record.id);
  return removeRecords({
    sensorRecordIds: fingerprintIds,
    walkSampleWhere: { walkId },
    annotationWhere: {
      OR: [{ smellWalkId: walkId }, { sensorRecordId: { in: fingerprintIds } }],
    },
  });
}
