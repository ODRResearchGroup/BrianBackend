import { Prisma } from "@prisma/client";
import prisma from "./prisma.js";

export type BeaconPlacement = { id: string; xM: number; yM: number };

export type BeaconModel = { rssiAt1m: number; exponent: number };

export type BeaconOrigin = {
  latitude: number;
  longitude: number;
  headingDeg: number;
};

export type BeaconSettings = {
  beacons: BeaconPlacement[];
  model: BeaconModel;
  origin: BeaconOrigin | null;
  updatedAt: string | null;
};

type SettingsValues = Omit<BeaconSettings, "updatedAt">;

export const DEFAULT_BEACON_SETTINGS: SettingsValues = {
  beacons: [
    { id: "01", xM: 0, yM: 0 },
    { id: "02", xM: 8, yM: 0 },
    { id: "03", xM: 8, yM: 6 },
    { id: "04", xM: 0, yM: 6 },
  ],
  model: { rssiAt1m: -59, exponent: 2.5 },
  origin: null,
};

const ID_PATTERN = /^[A-Za-z0-9_-]{1,16}$/;
const MAX_BEACONS = 20;
const MAX_COORDINATE_M = 200;

export type ValidationResult =
  | { ok: true; value: SettingsValues }
  | { ok: false; error: string };

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateOrigin(
  input: unknown,
): { ok: true; value: BeaconOrigin | null } | { ok: false; error: string } {
  if (input === null || input === undefined) {
    return { ok: true, value: null };
  }
  if (typeof input !== "object") {
    return { ok: false, error: "Room location must be an object or empty." };
  }
  const origin = input as Record<string, unknown>;
  if (
    !isFiniteNumber(origin.latitude) ||
    origin.latitude < -90 ||
    origin.latitude > 90 ||
    !isFiniteNumber(origin.longitude) ||
    origin.longitude < -180 ||
    origin.longitude > 180 ||
    !isFiniteNumber(origin.headingDeg) ||
    origin.headingDeg < 0 ||
    origin.headingDeg > 360
  ) {
    return {
      ok: false,
      error:
        "Room location needs latitude (-90 to 90), longitude (-180 to 180) and heading (0 to 360).",
    };
  }
  return {
    ok: true,
    value: {
      latitude: origin.latitude,
      longitude: origin.longitude,
      headingDeg: origin.headingDeg,
    },
  };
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

  const origin = validateOrigin(body.origin);
  if (!origin.ok) {
    return origin;
  }

  return {
    ok: true,
    value: {
      beacons,
      model: { rssiAt1m: model.rssiAt1m, exponent: model.exponent },
      origin: origin.value,
    },
  };
}

type StoredRow = {
  beacons: Prisma.JsonValue;
  rssiAt1m: number;
  exponent: number;
  originLatitude: number | null;
  originLongitude: number | null;
  originHeadingDeg: number | null;
  updatedAt: Date;
};

function originFromRow(row: StoredRow): BeaconOrigin | null {
  if (
    row.originLatitude === null ||
    row.originLongitude === null ||
    row.originHeadingDeg === null
  ) {
    return null;
  }
  return {
    latitude: row.originLatitude,
    longitude: row.originLongitude,
    headingDeg: row.originHeadingDeg,
  };
}

function settingsFromRow(row: StoredRow): BeaconSettings {
  return {
    beacons: row.beacons as unknown as BeaconPlacement[],
    model: { rssiAt1m: row.rssiAt1m, exponent: row.exponent },
    origin: originFromRow(row),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function loadBeaconSettings(): Promise<BeaconSettings> {
  const row = await prisma.beaconConfig.findUnique({
    where: { id: "default" },
  });
  if (!row) {
    return { ...DEFAULT_BEACON_SETTINGS, updatedAt: null };
  }
  return settingsFromRow(row);
}

export async function saveBeaconSettings(
  value: SettingsValues,
): Promise<BeaconSettings> {
  const beacons = value.beacons as unknown as Prisma.InputJsonValue;
  const data = {
    beacons,
    rssiAt1m: value.model.rssiAt1m,
    exponent: value.model.exponent,
    originLatitude: value.origin ? value.origin.latitude : null,
    originLongitude: value.origin ? value.origin.longitude : null,
    originHeadingDeg: value.origin ? value.origin.headingDeg : null,
  };
  const row = await prisma.beaconConfig.upsert({
    where: { id: "default" },
    create: { id: "default", ...data },
    update: data,
  });
  return settingsFromRow(row);
}
