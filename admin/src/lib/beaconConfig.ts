import { Prisma } from "@prisma/client";
import prisma from "../../../src/lib/prisma.js";

export type BeaconPlacement = { id: string; xM: number; yM: number };

export type BeaconModel = { rssiAt1m: number; exponent: number };

export type BeaconSettings = {
  beacons: BeaconPlacement[];
  model: BeaconModel;
  updatedAt: string | null;
};

export const DEFAULT_BEACON_SETTINGS: Omit<BeaconSettings, "updatedAt"> = {
  beacons: [
    { id: "01", xM: 0, yM: 0 },
    { id: "02", xM: 8, yM: 0 },
    { id: "03", xM: 8, yM: 6 },
    { id: "04", xM: 0, yM: 6 },
  ],
  model: { rssiAt1m: -59, exponent: 2.5 },
};

const ID_PATTERN = /^[A-Za-z0-9_-]{1,16}$/;
const MAX_BEACONS = 20;
const MAX_COORDINATE_M = 200;

export type ValidationResult =
  | { ok: true; value: Omit<BeaconSettings, "updatedAt"> }
  | { ok: false; error: string };

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function validateBeaconSettings(input: unknown): ValidationResult {
  if (typeof input !== "object" || input === null) {
    return { ok: false, error: "Settings must be an object." };
  }
  const body = input as Record<string, unknown>;

  if (
    !Array.isArray(body.beacons) ||
    body.beacons.length < 3 ||
    body.beacons.length > MAX_BEACONS
  ) {
    return {
      ok: false,
      error: `Use between 3 and ${MAX_BEACONS} beacons (at least 3 are needed to find a position).`,
    };
  }

  const seen = new Set<string>();
  const beacons: BeaconPlacement[] = [];
  for (const item of body.beacons) {
    if (typeof item !== "object" || item === null) {
      return { ok: false, error: "Each beacon needs an id, xM and yM." };
    }
    const beacon = item as Record<string, unknown>;
    const id = typeof beacon.id === "string" ? beacon.id.trim() : "";
    if (!ID_PATTERN.test(id)) {
      return {
        ok: false,
        error: `Beacon id "${String(beacon.id ?? "")}" must be 1 to 16 letters, digits, "-" or "_".`,
      };
    }
    if (seen.has(id)) {
      return { ok: false, error: `Beacon id ${id} is used more than once.` };
    }
    seen.add(id);
    if (
      !isFiniteNumber(beacon.xM) ||
      !isFiniteNumber(beacon.yM) ||
      Math.abs(beacon.xM) > MAX_COORDINATE_M ||
      Math.abs(beacon.yM) > MAX_COORDINATE_M
    ) {
      return {
        ok: false,
        error: `Beacon ${id} needs xM and yM in metres (within ±${MAX_COORDINATE_M}).`,
      };
    }
    beacons.push({ id, xM: beacon.xM, yM: beacon.yM });
  }

  const model = (body.model ?? {}) as Record<string, unknown>;
  if (
    !isFiniteNumber(model.rssiAt1m) ||
    model.rssiAt1m < -100 ||
    model.rssiAt1m > 0
  ) {
    return {
      ok: false,
      error: "rssiAt1m must be a number between -100 and 0.",
    };
  }
  if (
    !isFiniteNumber(model.exponent) ||
    model.exponent < 1 ||
    model.exponent > 6
  ) {
    return { ok: false, error: "exponent must be a number between 1 and 6." };
  }

  return {
    ok: true,
    value: {
      beacons,
      model: { rssiAt1m: model.rssiAt1m, exponent: model.exponent },
    },
  };
}

export async function loadBeaconSettings(): Promise<BeaconSettings> {
  const row = await prisma.beaconConfig.findUnique({
    where: { id: "default" },
  });
  if (!row) {
    return { ...DEFAULT_BEACON_SETTINGS, updatedAt: null };
  }
  return {
    beacons: row.beacons as unknown as BeaconPlacement[],
    model: { rssiAt1m: row.rssiAt1m, exponent: row.exponent },
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function saveBeaconSettings(
  value: Omit<BeaconSettings, "updatedAt">,
): Promise<BeaconSettings> {
  const beacons = value.beacons as unknown as Prisma.InputJsonValue;
  const row = await prisma.beaconConfig.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      beacons,
      rssiAt1m: value.model.rssiAt1m,
      exponent: value.model.exponent,
    },
    update: {
      beacons,
      rssiAt1m: value.model.rssiAt1m,
      exponent: value.model.exponent,
    },
  });
  return {
    beacons: row.beacons as unknown as BeaconPlacement[],
    model: { rssiAt1m: row.rssiAt1m, exponent: row.exponent },
    updatedAt: row.updatedAt.toISOString(),
  };
}
