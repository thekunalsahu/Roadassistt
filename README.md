# RoadAssist

RoadAssist is a mobile-friendly and desktop-compatible 3D road safety and navigation web app built for route planning, live driving guidance, on-device pothole detection, and verified pothole incident reporting.

## Features

- **3D Interactive Design (Three.js)**: Live 3D connected vehicle & pothole scan hero, 3D wireframe telemetry wave, draggable 3D hazard radar sphere synced with live database coordinates, and a real-time 3D driving twin.
- **Map, Search & Routing**: Leaflet + OpenStreetMap tiles, Nominatim place search, OSRM driving routes, and turn-by-turn steps.
- **Live Voice Guidance & Hazard Alerts**: Opt-in GPS tracking with English (`en-IN`) turn cues, configurable ahead alerts (`150 m` default far cue + optional `50 m` follow-up cue along the active route), distinct wording for verified vs. pending/unverified reports, and hands-free guidance once navigation starts.
- **On-Device Rear Camera Detection**: OpenCV.js + ONNX Runtime Web + YOLO11n (`pothole2v_320.onnx`) run locally in the browser. Camera frames are never uploaded automatically.
- **Neon Postgres Incident Database (`GET`, `POST /api/incidents`)**: Read active reports (excluding `'resolved'` and `'rejected'` by default; `?include_resolved=true` to include them) and submit user-confirmed pothole reports (`status = 'Needs review'`, with GPS accuracy and optional compressed JPEG/PNG/WebP evidence photo up to 500 KB). No unauthenticated verification/resolve mutations are exposed on the API.

## Database Setup (Neon PostgreSQL)

1. Create a Neon PostgreSQL database and copy your connection string.
2. Apply the schema migration in `db/schema.sql` against your Neon database (e.g. via the Neon SQL Editor or `psql "$DATABASE_URL" -f db/schema.sql`).
3. Add `DATABASE_URL` to your local `.env` (never commit `.env`) or Vercel Project Environment Variables.

## Deploy to Vercel

1. Link this folder to your Vercel project.
2. Add `DATABASE_URL` as a Vercel environment variable.
3. Deploy with `npx vercel --prod`.

> Note: OpenStreetMap tiles, Nominatim, and OSRM are public services with usage limits; use contracted endpoints for high production traffic. Browser geolocation and camera require HTTPS (or `localhost`) and explicit user permission. The YOLO ONNX model (~10 MB) and ORT WASM files load on first camera use and require an internet connection.

## Project Files

```text
index.html                              App shell & reference-matched 3D showcase
db/schema.sql                           Neon PostgreSQL incidents table & indexes
api/incidents.js                        Vercel serverless GET/POST incident API
roadassist/assets/app.css               Responsive mobile & desktop styles
roadassist/assets/app.js                Navigation, camera capture, DB explorer & modals
roadassist/assets/scenes3d.js           Three.js 3D models, radar globe & animations
roadassist/assets/roadassist-camera.js  On-device OpenCV.js + ONNX Runtime YOLO pipeline
roadassist/assets/vendor/               Vendored Leaflet, OpenCV.js, ONNX Runtime, Three.js
vercel.json                             Vercel function configuration
```
