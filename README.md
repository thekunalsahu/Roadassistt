# RoadAssist

RoadAssist is a mobile-friendly web navigation app for route planning and pothole alerts. The Vercel web app is the sole application runtime.

## Features

- OpenStreetMap road map, place search, and driving routes.
- Live location guidance with voice directions and saved pothole alerts within 150 metres of a route.
- Rear-camera pothole detection using OpenCV.js and a YOLO ONNX model in the browser. Camera frames are processed on the device and are not uploaded for inference.
- Green bounding boxes for detections and a retry control if model assets fail to load.
- Neon-backed read-only incident API for pothole reports and evidence photos.

## Deploy to Vercel

1. Link this folder to the RoadAssist Vercel project.
2. Add `DATABASE_URL` as a Vercel environment variable for the Neon database.
3. Deploy with `npx vercel --prod`.

The map uses OpenStreetMap tiles, Nominatim search, and OSRM routing. These public services have usage limits; use contracted endpoints for production traffic. Browser location and camera require HTTPS and user permission. The YOLO ONNX model, OpenCV runtime, and ONNX Runtime load on first camera use and require a network connection. Detection quality and speed vary by camera, lighting, and phone.

## Project files

```text
index.html                         Web navigation app
api/incidents.js                   Neon incident endpoint
roadassist/assets/roadassist-camera.js  On-device OpenCV + YOLO camera pipeline
roadassist/assets/vendor/           Leaflet, OpenCV.js, ONNX Runtime
vercel.json                        Vercel function configuration
```
