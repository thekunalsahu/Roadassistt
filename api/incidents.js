import { neon } from "@neondatabase/serverless";

export default async function handler(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({ error: "Method not allowed" });
  }
  if (!process.env.DATABASE_URL) {
    return response.status(503).json({ error: "RoadAssist database is not connected yet." });
  }
  try {
    const sql = neon(process.env.DATABASE_URL);
    const incidents = await sql`
      SELECT id, created_at, source, label, confidence, size_label, latitude, longitude,
             status, notes, is_sample,
             CASE WHEN evidence_data IS NULL THEN NULL ELSE encode(evidence_data, 'base64') END AS photo
      FROM incidents
      WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND status <> 'Resolved'
      ORDER BY created_at DESC
      LIMIT 500
    `;
    response.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=60");
    return response.status(200).json({ incidents });
  } catch (error) {
    console.error("RoadAssist incident query failed", error);
    return response.status(503).json({ error: "Incident data is temporarily unavailable." });
  }
}
