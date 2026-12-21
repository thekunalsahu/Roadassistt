-- RoadAssist Neon PostgreSQL Schema
-- Run this migration once against your Neon database before deploying or testing /api/incidents.

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL DEFAULT 'user-report',
  label TEXT NOT NULL DEFAULT 'Pothole',
  confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0 CHECK (confidence >= 0 AND confidence <= 1),
  size_label TEXT NOT NULL DEFAULT 'Medium' CHECK (size_label IN ('Small', 'Medium', 'Large', 'Unknown')),
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude >= -90 AND latitude <= 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude >= -180 AND longitude <= 180),
  status TEXT NOT NULL DEFAULT 'Needs review' CHECK (status IN ('Needs review', 'Verified', 'Resolved', 'Rejected')),
  notes TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500),
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  evidence_data BYTEA
);

CREATE INDEX IF NOT EXISTS idx_incidents_active_created
  ON incidents (created_at DESC)
  WHERE LOWER(status) NOT IN ('resolved', 'rejected');

CREATE INDEX IF NOT EXISTS idx_incidents_geo
  ON incidents (latitude, longitude);
