import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";

const ALLOWED_SIZES = new Set(["Small", "Medium", "Large", "Unknown"]);
const ALLOWED_SOURCES = new Set(["user-report", "camera-confirmed"]);
const MAX_PHOTO_BYTES = 512 * 1024;
const MAX_NOTES_LEN = 500;
const MAX_LABEL_LEN = 80;
const GPS_ACCURACY_TAG_RE = /\s*\[GPS ±(\d+(?:\.\d+)?) m\]$/;

function parseJsonBody(request) {
  if (request.body && typeof request.body === "object") {
    return Promise.resolve(request.body);
  }
  if (typeof request.body === "string") {
    try {
      return Promise.resolve(JSON.parse(request.body));
    } catch {
      return Promise.reject(new Error("INVALID_JSON"));
    }
  }
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > 800 * 1024) {
        reject(new Error("PAYLOAD_TOO_LARGE"));
        request.destroy();
        return;
      }
      raw += chunk;
    });
    request.on("end", () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    request.on("error", () => reject(new Error("READ_ERROR")));
  });
}

function decodePhoto(photoInput) {
  if (photoInput === undefined || photoInput === null || photoInput === "") {
    return null;
  }
  if (typeof photoInput !== "string") {
    throw new Error("Photo must be a base64 string.");
  }
  let base64 = photoInput.trim();
  const match = base64.match(/^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (match) {
    base64 = match[1];
  } else if (base64.startsWith("data:")) {
    throw new Error("Only JPEG, PNG, or WebP evidence images are supported.");
  } else if (!/^[A-Za-z0-9+/=]+$/.test(base64)) {
    throw new Error("Evidence photo is not valid base64 image data.");
  }

  const buffer = Buffer.from(base64, "base64");
  if (!buffer.length) {
    return null;
  }
  if (buffer.length > MAX_PHOTO_BYTES) {
    throw new Error("Evidence photo exceeds the 500 KB limit.");
  }
  return buffer;
}

function formatIncident(row) {
  const rawNotes = typeof row.notes === "string" ? row.notes : "";
  const accMatch = rawNotes.match(GPS_ACCURACY_TAG_RE);
  const parsedAccuracy = accMatch ? Number(accMatch[1]) : null;
  const cleanNotes = accMatch ? rawNotes.replace(GPS_ACCURACY_TAG_RE, "").trim() : rawNotes;

  return {
    id: String(row.id),
    created_at: row.created_at,
    source: row.source || "user-report",
    label: row.label || "Pothole",
    confidence: Number.isFinite(Number(row.confidence)) ? Number(row.confidence) : null,
    size_label: row.size_label || "Unknown",
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    location_accuracy: Number.isFinite(parsedAccuracy) ? parsedAccuracy : null,
    status: row.status || "Needs review",
    notes: cleanNotes,
    is_sample: Boolean(row.is_sample),
    photo: row.photo || null,
  };
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const p = Math.PI / 180;
  const dLat = (lat2 - lat1) * p;
  const dLon = (lon2 - lon1) * p;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, a)));
}

export default async function handler(request, response) {
  response.setHeader("X-Content-Type-Options", "nosniff");

  if (!["GET", "POST", "PATCH"].includes(request.method)) {
    response.setHeader("Allow", "GET, POST, PATCH");
    return response.status(405).json({ error: "Method not allowed." });
  }

  if (!process.env.DATABASE_URL) {
    return response.status(503).json({
      error: "RoadAssist database is not connected yet.",
      code: "DB_NOT_CONFIGURED",
    });
  }

  const sql = neon(process.env.DATABASE_URL);

  if (request.method === "GET") {
    try {
      const url = new URL(request.url || "/api/incidents", "http://localhost");
      const includeResolved = url.searchParams.get("include_resolved") === "true";
      const rawLimit = Number(url.searchParams.get("limit"));
      const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 500;

      const rows = includeResolved
        ? await sql`
            SELECT id, created_at, source, label, confidence, size_label, latitude, longitude,
                   status, notes, is_sample,
                   CASE WHEN evidence_data IS NULL THEN NULL ELSE encode(evidence_data, 'base64') END AS photo
            FROM incidents
            WHERE latitude IS NOT NULL AND longitude IS NOT NULL
            ORDER BY created_at DESC
            LIMIT ${limit}
          `
        : await sql`
            SELECT id, created_at, source, label, confidence, size_label, latitude, longitude,
                   status, notes, is_sample,
                   CASE WHEN evidence_data IS NULL THEN NULL ELSE encode(evidence_data, 'base64') END AS photo
            FROM incidents
            WHERE latitude IS NOT NULL
              AND longitude IS NOT NULL
              AND LOWER(COALESCE(status, 'needs review')) NOT IN ('resolved', 'rejected')
            ORDER BY created_at DESC
            LIMIT ${limit}
          `;

      response.setHeader("Cache-Control", "s-maxage=10, stale-while-revalidate=30");
      return response.status(200).json({
        incidents: rows.map(formatIncident),
        fetched_at: new Date().toISOString(),
      });
    } catch (error) {
      console.error("RoadAssist incident query failed", error?.message || error);
      return response.status(503).json({ error: "Incident data is temporarily unavailable." });
    }
  }

  if (request.method === "POST") {
    let body;
    try {
      body = await parseJsonBody(request);
    } catch (err) {
      if (err.message === "PAYLOAD_TOO_LARGE") {
        return response.status(413).json({ error: "Report payload is too large. Keep photos under 500 KB." });
      }
      return response.status(400).json({ error: "Invalid JSON request body." });
    }

    if (body?.confirmed !== true) {
      return response.status(400).json({
        error: "Explicit user confirmation is required before saving a pothole report.",
      });
    }

    const lat = Number(body.latitude);
    const lon = Number(body.longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      return response.status(400).json({ error: "Valid latitude and longitude coordinates are required." });
    }

    let accuracyTag = "";
    if (body.location_accuracy !== undefined && body.location_accuracy !== null && body.location_accuracy !== "") {
      const acc = Number(body.location_accuracy);
      if (!Number.isFinite(acc) || acc <= 0 || acc > 50000) {
        return response.status(400).json({ error: "GPS accuracy must be a positive number in metres." });
      }
      accuracyTag = ` [GPS ±${Math.round(acc)} m]`;
    }

    const rawLabel = typeof body.label === "string" ? body.label.trim() : "Pothole";
    const label = (rawLabel || "Pothole").slice(0, MAX_LABEL_LEN);
    const sizeLabel = ALLOWED_SIZES.has(body.size_label) ? body.size_label : "Medium";
    const source = ALLOWED_SOURCES.has(body.source) ? body.source : "user-report";

    const rawConfidence =
      body.confidence === undefined || body.confidence === null || body.confidence === ""
        ? source === "camera-confirmed"
          ? 0.5
          : 1
        : Number(body.confidence);
    if (!Number.isFinite(rawConfidence) || rawConfidence < 0 || rawConfidence > 1) {
      return response.status(400).json({ error: "Confidence must be between 0 and 1." });
    }

    const baseNotes = typeof body.notes === "string" ? body.notes.trim() : "";
    const maxBaseLen = Math.max(0, MAX_NOTES_LEN - accuracyTag.length);
    const storedNotes = `${baseNotes.slice(0, maxBaseLen)}${accuracyTag}`.trim();

    let photoBuffer = null;
    try {
      photoBuffer = decodePhoto(body.photo);
    } catch (err) {
      return response.status(400).json({ error: err.message });
    }

    const id = `ra-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();

    try {
      // All user-submitted reports enter as pending/unverified ('Needs review')
      const inserted = await sql`
        INSERT INTO incidents (
          id, created_at, source, label, confidence, size_label,
          latitude, longitude, status, notes, evidence_data
        )
        VALUES (
          ${id}, ${createdAt}, ${source}, ${label}, ${rawConfidence}, ${sizeLabel},
          ${lat}, ${lon}, 'Needs review', ${storedNotes}, ${photoBuffer}
        )
        RETURNING id, created_at, source, label, confidence, size_label, latitude, longitude,
                  status, notes, is_sample,
                  CASE WHEN evidence_data IS NULL THEN NULL ELSE encode(evidence_data, 'base64') END AS photo
      `;

      response.setHeader("Cache-Control", "no-store");
      return response.status(201).json({ incident: formatIncident(inserted[0]) });
    } catch (error) {
      console.error("RoadAssist incident insert failed", error?.message || error);
      return response.status(503).json({ error: "Could not save the pothole report right now." });
    }
  }

  if (request.method === "PATCH") {
    let body;
    try {
      body = await parseJsonBody(request);
    } catch {
      return response.status(400).json({ error: "Invalid JSON request body." });
    }

    if (body?.action !== "auto_resolve" || body?.source !== "camera-clear") {
      return response.status(400).json({ error: "Unsupported update action." });
    }

    const id = typeof body.id === "string" ? body.id.trim() : "";
    const clearFrames = Number(body.clear_frames);
    const driverLat = Number(body.latitude);
    const driverLon = Number(body.longitude);
    const acc =
      body.gps_accuracy === undefined || body.gps_accuracy === null || body.gps_accuracy === ""
        ? null
        : Number(body.gps_accuracy);

    if (!id) {
      return response.status(400).json({ error: "Incident ID is required." });
    }
    if (!Number.isFinite(clearFrames) || clearFrames < 6) {
      return response.status(400).json({ error: "At least 6 consecutive clear camera frames are required." });
    }
    if (
      !Number.isFinite(driverLat) ||
      driverLat < -90 ||
      driverLat > 90 ||
      !Number.isFinite(driverLon) ||
      driverLon < -180 ||
      driverLon > 180
    ) {
      return response.status(400).json({ error: "Valid driver GPS coordinates are required." });
    }
    if (acc !== null && (!Number.isFinite(acc) || acc <= 0 || acc > 60)) {
      return response.status(400).json({ error: "GPS accuracy must be <= 60 m to auto-resolve a pothole." });
    }

    try {
      const existingRows = await sql`
        SELECT id, latitude, longitude, status, notes, is_sample
        FROM incidents
        WHERE id = ${id}
        LIMIT 1
      `;
      if (!existingRows.length) {
        return response.status(404).json({ error: "Incident not found." });
      }
      const existing = existingRows[0];
      if (existing.is_sample) {
        return response.status(403).json({ error: "Sample incidents cannot be auto-removed." });
      }
      if (["resolved", "rejected"].includes(String(existing.status || "").toLowerCase())) {
        return response.status(200).json({ incident: formatIncident(existing), already_resolved: true });
      }

      const gapMeters = haversineMeters(
        driverLat,
        driverLon,
        Number(existing.latitude),
        Number(existing.longitude)
      );
      if (gapMeters > 45) {
        return response.status(400).json({
          error: "Driver must be within 45 m of the pothole coordinate to auto-resolve it.",
        });
      }

      const tag = ` [Auto-resolved: clear road verified (${Math.round(clearFrames)} frames, ${Math.round(gapMeters)} m) ${new Date().toISOString().slice(0, 10)}]`;
      const nextNotes = `${String(existing.notes || "").slice(0, Math.max(0, MAX_NOTES_LEN - tag.length))}${tag}`.trim();

      const updated = await sql`
        UPDATE incidents
        SET status = 'Resolved',
            notes = ${nextNotes}
        WHERE id = ${id}
          AND is_sample = FALSE
        RETURNING id, created_at, source, label, confidence, size_label, latitude, longitude,
                  status, notes, is_sample,
                  CASE WHEN evidence_data IS NULL THEN NULL ELSE encode(evidence_data, 'base64') END AS photo
      `;

      response.setHeader("Cache-Control", "no-store");
      return response.status(200).json({ incident: formatIncident(updated[0]) });
    } catch (error) {
      console.error("RoadAssist incident auto-resolve failed", error?.message || error);
      return response.status(503).json({ error: "Could not auto-resolve the pothole right now." });
    }
  }
}
