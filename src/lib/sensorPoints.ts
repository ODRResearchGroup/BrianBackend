export const WALK_SAMPLE_MEASUREMENT = "smell_walk_point";
export const SENSOR_RECORD_MEASUREMENT = "sensor_record";

export const TAG_COLUMNS: Record<string, string[]> = {
  [WALK_SAMPLE_MEASUREMENT]: ["device_name", "walk_id", "date", "environment"],
  [SENSOR_RECORD_MEASUREMENT]: ["record_id"],
};

export const LEGACY_READING_FIELDS: Record<string, string> = {
  ch4: "CH4",
  no2: "NO2",
  voc: "VOC",
  nh3: "NH3",
  hcho: "HCHO",
  odour: "Odour",
  etoh: "Etoh",
  h2s: "H2S",
  co: "CO",
  smoke: "Smoke",
  h2: "H2",
  temperature: "TempC",
  pressure: "PressureHPa",
  humidity: "HumidityPct",
  altitude: "AltitudeM",
  bme680GasResistance: "GasResOhm",
};

export const LEGACY_DELTA_FIELDS: Record<string, string> = {
  deltaCh4: "CH4",
  deltaNh3: "NH3",
  deltaHcho: "HCHO",
  deltaVoc: "VOC",
  deltaOdour: "Odour",
  deltaH2s: "H2S",
  deltaEtoh: "Etoh",
  deltaNo2: "NO2",
};

const WALK_LOCATION_FIELDS: Record<string, "latitude" | "longitude" | "accuracyM" | "posXM" | "posYM"> = {
  latitude: "latitude",
  longitude: "longitude",
  accuracy_m: "accuracyM",
  pos_x_m: "posXM",
  pos_y_m: "posYM",
};

export type InfluxPoint = {
  measurement: string;
  tags: Record<string, string>;
  fields: Record<string, number | string | boolean>;
  timeMs: number;
};

export type WalkSampleRow = {
  id: string;
  walkId: string;
  deviceName: string | null;
  recordedAt: Date;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  posXM: number | null;
  posYM: number | null;
  positionSource: string | null;
  environment: string | null;
  readings: Record<string, number>;
  beaconRssi: Record<string, number> | null;
};

export type SensorRecordRow = {
  id: string;
  walkId: string | null;
  title: string;
  description: string;
  deviceName: string | null;
  recordedAt: Date;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  readings: Record<string, number>;
  deltas: Record<string, number>;
};

export type SensorRecordInput =
  | { kind: "walk_sample"; row: WalkSampleRow }
  | { kind: "fingerprint"; row: SensorRecordRow };

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

const ID_PATTERN = /^[A-Za-z0-9._-]{1,200}$/;
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const BEACON_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,80}$/;
const MAX_MAP_KEYS = 64;
const MAX_TEXT = 1000;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function nanosToMs(nanoseconds: string): number {
  const value = BigInt(nanoseconds);
  return Number((value + BigInt(500000)) / BigInt(1000000));
}

export function rfc3339ToMs(value: string): number {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/.exec(
    value,
  );
  if (!match) {
    throw new Error(`Invalid RFC 3339 timestamp: ${value}`);
  }
  const [, base, fraction = "", zone] = match;
  const seconds = Date.parse(`${base}${zone}`);
  if (Number.isNaN(seconds)) {
    throw new Error(`Invalid RFC 3339 timestamp: ${value}`);
  }
  return seconds + Number(fraction.padEnd(3, "0").slice(0, 3));
}

function splitUnescaped(input: string, separator: string, respectQuotes: boolean): string[] {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (char === "\\" && i + 1 < input.length) {
      current += char + input[i + 1];
      i += 1;
      continue;
    }
    if (respectQuotes && char === '"') {
      quoted = !quoted;
    }
    if (char === separator && !quoted) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function unescapeLineText(value: string): string {
  return value.replace(/\\(.)/g, "$1");
}

function parseFieldValue(raw: string): number | string | boolean {
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    return unescapeLineText(raw.slice(1, -1));
  }
  if (raw === "true" || raw === "t" || raw === "T" || raw === "True" || raw === "TRUE") {
    return true;
  }
  if (raw === "false" || raw === "f" || raw === "F" || raw === "False" || raw === "FALSE") {
    return false;
  }
  const numeric = raw.endsWith("i") ? raw.slice(0, -1) : raw;
  const value = Number(numeric);
  if (!Number.isFinite(value)) {
    throw new Error(`Unsupported line protocol field value: ${raw}`);
  }
  return value;
}

export function parseLineProtocol(text: string): InfluxPoint[] {
  return text
    .split("\n")
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .map(parseLine);
}

function parseLine(line: string): InfluxPoint {
  const sections = splitUnescaped(line, " ", false);
  if (sections.length !== 3) {
    throw new Error(`Malformed line protocol line: ${line.slice(0, 120)}`);
  }
  const [head, fieldSection, timestamp] = sections;
  const [measurementRaw, ...tagParts] = splitUnescaped(head, ",", false);

  const tags: Record<string, string> = {};
  for (const part of tagParts) {
    const [key, ...valueParts] = splitUnescaped(part, "=", false);
    tags[unescapeLineText(key)] = unescapeLineText(valueParts.join("="));
  }

  const fields: Record<string, number | string | boolean> = {};
  for (const part of splitUnescaped(fieldSection, ",", true)) {
    const [key, ...valueParts] = splitUnescaped(part, "=", true);
    fields[unescapeLineText(key)] = parseFieldValue(valueParts.join("="));
  }

  return {
    measurement: unescapeLineText(measurementRaw),
    tags,
    fields,
    timeMs: nanosToMs(timestamp),
  };
}

export function walkSampleFromPoint(point: InfluxPoint): WalkSampleRow {
  const walkId = point.tags.walk_id;
  if (!walkId) {
    throw new Error("Walk sample point has no walk_id tag");
  }

  const row: WalkSampleRow = {
    id: `${walkId}-${point.timeMs}`,
    walkId,
    deviceName: point.tags.device_name ?? null,
    recordedAt: new Date(point.timeMs),
    latitude: null,
    longitude: null,
    accuracyM: null,
    posXM: null,
    posYM: null,
    positionSource: null,
    environment: point.tags.environment ?? null,
    readings: {},
    beaconRssi: null,
  };

  const beaconRssi: Record<string, number> = {};
  for (const [key, value] of Object.entries(point.fields)) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      continue;
    }
    const locationKey = WALK_LOCATION_FIELDS[key];
    if (locationKey) {
      row[locationKey] = value;
    } else if (key.startsWith("rssi_")) {
      beaconRssi[key.slice("rssi_".length)] = value;
    } else {
      row.readings[key] = value;
    }
  }
  if (Object.keys(beaconRssi).length > 0) {
    row.beaconRssi = beaconRssi;
  }
  return row;
}

export function sensorRecordFromPoint(point: InfluxPoint): {
  row: SensorRecordRow;
  unmappedFields: string[];
} {
  const id = point.tags.record_id;
  if (!id) {
    throw new Error("Sensor record point has no record_id tag");
  }

  const row: SensorRecordRow = {
    id,
    walkId: null,
    title: "",
    description: "",
    deviceName: null,
    recordedAt: new Date(point.timeMs),
    latitude: null,
    longitude: null,
    accuracyM: null,
    readings: {},
    deltas: {},
  };
  const unmappedFields: string[] = [];

  for (const [key, value] of Object.entries(point.fields)) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      continue;
    }
    if (key === "latitude") {
      row.latitude = value;
    } else if (key === "longitude") {
      row.longitude = value;
    } else if (key === "accuracy_m") {
      row.accuracyM = value;
    } else if (LEGACY_READING_FIELDS[key]) {
      row.readings[LEGACY_READING_FIELDS[key]] = value;
    } else if (LEGACY_DELTA_FIELDS[key]) {
      row.deltas[LEGACY_DELTA_FIELDS[key]] = value;
    } else {
      unmappedFields.push(key);
    }
  }
  return { row, unmappedFields };
}

function fail<T>(error: string): ParseResult<T> {
  return { ok: false, error };
}

function parseIdentifier(value: unknown): string | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  return typeof value === "string" && ID_PATTERN.test(value) ? value : undefined;
}

function parseCoordinate(value: unknown, limit: number): number | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  return isFiniteNumber(value) && Math.abs(value) <= limit ? value : undefined;
}

function parseOptionalNumber(value: unknown): number | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  return isFiniteNumber(value) ? value : undefined;
}

function parseText(value: unknown, maxLength: number): string | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  return typeof value === "string" && value.length <= maxLength ? value : undefined;
}

function parseNumberMap(
  value: unknown,
  keyPattern: RegExp = KEY_PATTERN,
): Record<string, number> | null {
  if (value === undefined || value === null) {
    return {};
  }
  if (!isRecord(value)) {
    return null;
  }
  const entries = Object.entries(value).filter(
    ([, item]) => item !== null && item !== undefined,
  );
  if (entries.length > MAX_MAP_KEYS) {
    return null;
  }
  const map: Record<string, number> = {};
  for (const [key, item] of entries) {
    if (!keyPattern.test(key) || !isFiniteNumber(item)) {
      return null;
    }
    map[key] = item;
  }
  return map;
}

export function parseSensorRecordBody(body: unknown): ParseResult<SensorRecordInput> {
  if (!isRecord(body)) {
    return fail("A JSON sensor record is required");
  }
  const id = typeof body.id === "string" && ID_PATTERN.test(body.id) ? body.id : null;
  if (!id) {
    return fail("A valid id is required");
  }
  if (!isFiniteNumber(body.recordedAt) || body.recordedAt < 0) {
    return fail("recordedAt must be a Unix time in milliseconds");
  }
  const recordedAt = new Date(body.recordedAt);
  const walkId = parseIdentifier(body.walkId);
  if (walkId === undefined) {
    return fail("walkId is invalid");
  }
  const latitude = parseCoordinate(body.latitude, 90);
  const longitude = parseCoordinate(body.longitude, 180);
  const accuracyM = parseOptionalNumber(body.accuracyM);
  if (latitude === undefined || longitude === undefined || accuracyM === undefined) {
    return fail("latitude, longitude or accuracyM is invalid");
  }
  const readings = parseNumberMap(body.readings);
  if (readings === null) {
    return fail("readings must map sensor keys to numbers");
  }
  const deviceName = parseText(body.deviceName, 200);
  if (deviceName === undefined) {
    return fail("deviceName is invalid");
  }

  if (body.recordType === "walk_sample") {
    if (!walkId) {
      return fail("walk samples need a walkId");
    }
    const posXM = parseOptionalNumber(body.posXM);
    const posYM = parseOptionalNumber(body.posYM);
    const positionSource = parseText(body.positionSource, 20);
    const environment = parseText(body.environment, 40);
    const beaconRssi = parseNumberMap(body.beaconRssi, BEACON_KEY_PATTERN);
    if (posXM === undefined || posYM === undefined || positionSource === undefined ||
      environment === undefined || beaconRssi === null) {
      return fail("walk sample position fields are invalid");
    }
    return {
      ok: true,
      value: {
        kind: "walk_sample",
        row: {
          id,
          walkId,
          deviceName: deviceName ?? null,
          recordedAt,
          latitude,
          longitude,
          accuracyM,
          posXM,
          posYM,
          positionSource,
          environment,
          readings,
          beaconRssi: Object.keys(beaconRssi).length > 0 ? beaconRssi : null,
        },
      },
    };
  }

  if (body.recordType !== "fingerprint") {
    return fail("recordType must be walk_sample or fingerprint");
  }
  const title = parseText(body.title, MAX_TEXT);
  const description = parseText(body.description, MAX_TEXT);
  const deltas = parseNumberMap(body.deltas);
  if (title === undefined || description === undefined || deltas === null) {
    return fail("title, description or deltas are invalid");
  }
  return {
    ok: true,
    value: {
      kind: "fingerprint",
      row: {
        id,
        walkId: walkId ?? null,
        title: title ?? "",
        description: description ?? "",
        deviceName: deviceName ?? null,
        recordedAt,
        latitude,
        longitude,
        accuracyM,
        readings,
        deltas,
      },
    },
  };
}

export function legacyFingerprintPoint(body: Record<string, unknown>): InfluxPoint | null {
  if (typeof body.id !== "string") {
    return null;
  }
  const fields: Record<string, number> = {};
  for (const [key, value] of Object.entries(body)) {
    if (["id", "title", "description", "recordedAt"].includes(key)) {
      continue;
    }
    if (isFiniteNumber(value)) {
      fields[key] = value;
    }
  }
  if (Object.keys(fields).length === 0) {
    return null;
  }
  return {
    measurement: SENSOR_RECORD_MEASUREMENT,
    tags: { record_id: body.id },
    fields,
    timeMs: isFiniteNumber(body.recordedAt) ? body.recordedAt : Date.now(),
  };
}
