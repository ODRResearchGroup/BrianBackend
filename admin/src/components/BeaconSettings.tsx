import type { FormEvent } from "react";
import { useEffect, useMemo, useState } from "react";
import { request } from "../api";
import styles from "./BeaconSettings.module.css";

type BeaconRow = { id: string; xM: string; yM: string };

type Settings = {
  beacons: { id: string; xM: number; yM: number }[];
  model: { rssiAt1m: number; exponent: number };
  updatedAt: string | null;
};

const MAX_BEACONS = 20;

function nextBeaconId(rows: BeaconRow[]): string {
  const used = new Set(rows.map((row) => row.id.trim()));
  for (let n = 1; n <= MAX_BEACONS; n++) {
    const id = String(n).padStart(2, "0");
    if (!used.has(id)) return id;
  }
  return "";
}

export function BeaconSettings() {
  const [rows, setRows] = useState<BeaconRow[]>([]);
  const [rssiAt1m, setRssiAt1m] = useState("");
  const [exponent, setExponent] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    request("/admin/api/beacons")
      .then(async (response) => {
        const settings = (await response.json()) as Settings;
        setRows(
          settings.beacons.map((beacon) => ({
            id: beacon.id,
            xM: String(beacon.xM),
            yM: String(beacon.yM),
          })),
        );
        setRssiAt1m(String(settings.model.rssiAt1m));
        setExponent(String(settings.model.exponent));
        setUpdatedAt(settings.updatedAt);
      })
      .catch((loadError) =>
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load beacons",
        ),
      )
      .finally(() => setLoading(false));
  }, []);

  const preview = useMemo(() => {
    const points = rows
      .map((row) => ({ id: row.id, x: Number(row.xM), y: Number(row.yM) }))
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (points.length === 0) return null;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const minX = Math.min(...xs) - 1;
    const minY = Math.min(...ys) - 1;
    const width = Math.max(Math.max(...xs) + 1 - minX, 1);
    const depth = Math.max(Math.max(...ys) + 1 - minY, 1);
    const scale = 600 / width;
    return {
      points: points.map((p) => ({
        id: p.id,
        cx: (p.x - minX) * scale,
        cy: (p.y - minY) * scale,
      })),
      viewWidth: 600,
      viewHeight: depth * scale,
      polygon: points
        .map((p) => `${(p.x - minX) * scale},${(p.y - minY) * scale}`)
        .join(" "),
    };
  }, [rows]);

  const updateRow = (index: number, field: keyof BeaconRow, value: string) => {
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const payload = {
        beacons: rows.map((row) => ({
          id: row.id.trim(),
          xM: Number(row.xM),
          yM: Number(row.yM),
        })),
        model: { rssiAt1m: Number(rssiAt1m), exponent: Number(exponent) },
      };
      const response = await request("/admin/api/beacons", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const saved = (await response.json()) as Settings;
      setUpdatedAt(saved.updatedAt);
      setMessage(
        "Saved. Every app uses this layout from its next start, so restart the apps before a walk.",
      );
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Unable to save beacons",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <p className={styles.note}>Loading beacon layout…</p>;
  }

  return (
    <form className={styles.wrapper} onSubmit={save}>
      <section className={styles.section}>
        <h2 className={styles.heading}>Beacon layout</h2>
        <p className={styles.note}>
          Positions are in metres from one corner of the room: x along the long
          wall, y across it. Use at least 3 beacons, and 6 for a large room.
        </p>

        <div className={styles.table}>
          <div className={styles.rowHeader}>
            <span>Id</span>
            <span>x (m)</span>
            <span>y (m)</span>
            <span />
          </div>
          {rows.map((row, index) => (
            <div className={styles.row} key={index}>
              <input
                aria-label={`Beacon ${index + 1} id`}
                value={row.id}
                maxLength={16}
                onChange={(event) => updateRow(index, "id", event.target.value)}
                required
              />
              <input
                aria-label={`Beacon ${row.id} x`}
                type="number"
                step="0.1"
                value={row.xM}
                onChange={(event) => updateRow(index, "xM", event.target.value)}
                required
              />
              <input
                aria-label={`Beacon ${row.id} y`}
                type="number"
                step="0.1"
                value={row.yM}
                onChange={(event) => updateRow(index, "yM", event.target.value)}
                required
              />
              <button
                type="button"
                className={styles.remove}
                disabled={rows.length <= 3}
                onClick={() =>
                  setRows((current) => current.filter((_, i) => i !== index))
                }
              >
                Remove
              </button>
            </div>
          ))}
        </div>

        <button
          type="button"
          className={styles.secondary}
          disabled={rows.length >= MAX_BEACONS}
          onClick={() =>
            setRows((current) => [
              ...current,
              { id: nextBeaconId(current), xM: "0", yM: "0" },
            ])
          }
        >
          Add beacon
        </button>
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>Calibration</h2>
        <p className={styles.note}>
          rssiAt1m is the signal strength measured 1 m from a beacon, with the
          phone held as in use. The exponent is about 2 in open space and 2.5 to
          3 in a room with people and furniture.
        </p>
        <div className={styles.fields}>
          <label>
            rssiAt1m (dBm)
            <input
              type="number"
              step="1"
              value={rssiAt1m}
              onChange={(event) => setRssiAt1m(event.target.value)}
              required
            />
          </label>
          <label>
            Path-loss exponent
            <input
              type="number"
              step="0.1"
              value={exponent}
              onChange={(event) => setExponent(event.target.value)}
              required
            />
          </label>
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>Preview</h2>
        {preview ? (
          <svg
            className={styles.preview}
            viewBox={`0 0 ${preview.viewWidth} ${preview.viewHeight}`}
            role="img"
            aria-label="Beacon layout preview"
          >
            {rows.length >= 3 && (
              <polygon points={preview.polygon} strokeWidth={3} />
            )}
            {preview.points.map((point) => (
              <g key={point.id}>
                <circle cx={point.cx} cy={point.cy} r={9} />
                <text x={point.cx + 12} y={point.cy - 10} fontSize={22}>
                  {point.id}
                </text>
              </g>
            ))}
          </svg>
        ) : (
          <p className={styles.note}>
            Enter beacon positions to see the layout.
          </p>
        )}
      </section>

      {error && <p className={styles.error}>{error}</p>}
      {message && <p className={styles.message}>{message}</p>}

      <div className={styles.footer}>
        <span className={styles.note}>
          {updatedAt
            ? `Last saved ${new Date(updatedAt).toLocaleString()}`
            : "Not saved yet: the apps use the built-in default."}
        </span>
        <button className={styles.primary} type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save beacon layout"}
        </button>
      </div>
    </form>
  );
}
