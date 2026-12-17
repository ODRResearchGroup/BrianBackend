import { Router, Response } from "express";
import jwt from "jsonwebtoken";
import { requireAppSession } from "../middleware/appSession.js";
import {
  deleteSensorRecordCascade,
  deleteWalkCascade,
  saveSensorRecords,
  saveWalkSamples,
  upsertSensorRecord,
  upsertWalkSample,
} from "../lib/recordStore.js";
import {
  SensorRecordRow,
  WalkSampleRow,
  isRecord,
  legacyFingerprintPoint,
  parseLineProtocol,
  parseSensorRecordBody,
  sensorRecordFromPoint,
  walkSampleFromPoint,
  WALK_SAMPLE_MEASUREMENT,
  SENSOR_RECORD_MEASUREMENT,
} from "../lib/sensorPoints.js";

const router = Router();
const SAFE_ID = /^[A-Za-z0-9._-]{1,200}$/;

function routeParam(value: string | string[] | undefined): string | null {
  const id = Array.isArray(value) ? value[0] : value;
  return id && SAFE_ID.test(id) ? id : null;
}

router.post("/session", (req, res: Response) => {
  const secret = process.env.JWT_SECRET;
  const installationId = isRecord(req.body)
    ? req.body.installationId
    : undefined;

  if (!secret) {
    res.status(500).json({ error: "JWT_SECRET is not configured" });
    return;
  }
  if (
    typeof installationId !== "string" ||
    !/^[a-zA-Z0-9_-]{16,128}$/.test(installationId)
  ) {
    res.status(400).json({ error: "A valid installationId is required" });
    return;
  }

  const token = jwt.sign({ aud: "brian-mobile", installationId }, secret, {
    expiresIn: "1h",
  });
  res.json({ token, expiresIn: 3600 });
});

router.post(
  "/mobile/sensor-records",
  requireAppSession,
  async (req, res: Response) => {
    const parsed = parseSensorRecordBody(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    try {
      if (parsed.value.kind === "walk_sample") {
        await upsertWalkSample(parsed.value.row);
      } else {
        await upsertSensorRecord(parsed.value.row);
      }
      res.status(201).json({
        id: parsed.value.row.id,
        recordType: parsed.value.kind,
      });
    } catch (error) {
      console.error("Failed to save sensor record", error);
      res.status(500).json({ error: "Failed to save sensor record" });
    }
  },
);

router.delete(
  "/mobile/sensor-records/:id",
  requireAppSession,
  async (req, res: Response) => {
    const id = routeParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: "A valid sensor record id is required" });
      return;
    }

    try {
      const deleted = await deleteSensorRecordCascade(id);
      res.json({ deleted });
    } catch (error) {
      console.error("Failed to delete sensor record", error);
      res.status(500).json({ error: "Failed to delete sensor record" });
    }
  },
);

router.delete(
  "/mobile/walks/:walkId",
  requireAppSession,
  async (req, res: Response) => {
    const walkId = routeParam(req.params.walkId);
    if (!walkId) {
      res.status(400).json({ error: "A valid walk id is required" });
      return;
    }

    try {
      const deleted = await deleteWalkCascade(walkId);
      res.json({ deleted });
    } catch (error) {
      console.error("Failed to delete walk", error);
      res.status(500).json({ error: "Failed to delete walk" });
    }
  },
);

router.post(
  "/mobile/influx/timeseries",
  requireAppSession,
  async (req, res: Response) => {
    const point = isRecord(req.body) ? req.body.point : undefined;
    const lineProtocol = isRecord(point) ? point.lineProtocol : undefined;
    if (typeof lineProtocol !== "string") {
      res.status(400).json({ error: "A point is required" });
      return;
    }

    let points;
    try {
      points = parseLineProtocol(lineProtocol);
    } catch (error) {
      res.status(400).json({
        error:
          error instanceof Error ? error.message : "Malformed line protocol",
      });
      return;
    }

    try {
      const samples: WalkSampleRow[] = [];
      const records: SensorRecordRow[] = [];
      for (const item of points) {
        if (item.measurement === WALK_SAMPLE_MEASUREMENT) {
          samples.push(walkSampleFromPoint(item));
        } else if (item.measurement === SENSOR_RECORD_MEASUREMENT) {
          records.push(sensorRecordFromPoint(item).row);
        }
      }
      await saveWalkSamples(samples);
      await saveSensorRecords(records);
      res.status(204).end();
    } catch (error) {
      console.error("Failed to save legacy walk points", error);
      res.status(500).json({ error: "Failed to save walk points" });
    }
  },
);

router.post(
  "/mobile/sensor-record",
  requireAppSession,
  async (req, res: Response) => {
    const point = isRecord(req.body) ? legacyFingerprintPoint(req.body) : null;
    if (!point) {
      res.status(400).json({
        error: "A valid sensor record with numeric fields is required",
      });
      return;
    }

    try {
      const { row } = sensorRecordFromPoint(point);
      const body = req.body as Record<string, unknown>;
      row.title = typeof body.title === "string" ? body.title : "";
      row.description =
        typeof body.description === "string" ? body.description : "";
      await saveSensorRecords([row]);
      res.status(204).end();
    } catch (error) {
      console.error("Failed to save legacy sensor record", error);
      res.status(500).json({ error: "Failed to save sensor record" });
    }
  },
);

export default router;
