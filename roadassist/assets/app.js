import {
  initHero3D,
  initCarPothole3D,
  initDrivingTwin3D,
} from "/roadassist/assets/scenes3d.js?v=8";
import { ICONS, maneuverIconSvg } from "/roadassist/assets/icons.js?v=8";

const $ = (id) => document.getElementById(id);

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));

const fmt = (m) =>
  m < 1000 ? `${Math.max(0, Math.round(m))} m` : `${(m / 1000).toFixed(1)} km`;

const fmtDuration = (secs) => {
  const mins = Math.max(1, Math.round((secs || 0) / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${h} hr ${rem} min` : `${h} hr`;
};

const fmtArrival = (secs) => {
  const eta = new Date(Date.now() + (secs || 0) * 1000);
  return eta.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

function distance(a, b) {
  const r = 6371000;
  const p = Math.PI / 180;
  const dl = (b.lat - a.lat) * p;
  const dn = (b.lon - a.lon) * p;
  const x =
    Math.sin(dl / 2) ** 2 +
    Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin(dn / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(x));
}

function bearing(a, b) {
  const p = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * p) * Math.cos(b.lat * p);
  const x =
    Math.cos(a.lat * p) * Math.sin(b.lat * p) -
    Math.sin(a.lat * p) * Math.cos(b.lat * p) * Math.cos((b.lon - a.lon) * p);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function destinationPoint(lat, lon, bearingDeg, distanceMeters) {
  const R = 6371000;
  const d = Math.max(0, Number(distanceMeters) || 0) / R;
  const br = (Number(bearingDeg) * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const sinLat2 = Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(br) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    );
  return { lat: (lat2 * 180) / Math.PI, lon: (lon2 * 180) / Math.PI };
}

function maneuver(s) {
  const m = s.maneuver || {};
  const t = m.type || "continue";
  const mod = m.modifier || "";
  const verb =
    {
      turn: "Turn",
      fork: "Keep",
      merge: "Merge",
      roundabout: "Enter roundabout",
      rotary: "Enter roundabout",
      "roundabout turn": "At roundabout, turn",
      "exit roundabout": "Exit roundabout",
      "exit rotary": "Exit roundabout",
      "off ramp": "Take exit",
      "on ramp": "Take ramp",
      exit: "Exit",
      continue: "Continue",
      arrive: "Arrive",
      newname: "Continue",
      "new name": "Continue",
      endofroad: "Turn",
      "end of road": "Turn",
    }[t] || "Continue";
  const withMod = ["turn", "fork", "merge", "endofroad", "end of road", "off ramp", "on ramp", "roundabout turn"].includes(t) && mod;
  return `${verb}${withMod ? ` ${mod}` : ""}${s.name ? ` onto ${s.name}` : ""}`;
}

function maneuverGlyph(s) {
  const mod = s?.maneuver?.modifier || "";
  const type = s?.maneuver?.type || "";
  if (type === "arrive") return "🏁";
  if (type === "roundabout") return "⮂";
  if (mod.includes("uturn")) return "↶";
  if (mod.includes("sharp left")) return "↙";
  if (mod.includes("sharp right")) return "↘";
  if (mod.includes("left")) return "↰";
  if (mod.includes("right")) return "↱";
  return "↑";
}

function projectToRoute(ll, coords) {
  if (!coords?.length) return { distance: Infinity, along: 0, bearing: null };
  let best = { distance: Infinity, along: 0, bearing: null };
  let walk = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const d = distance(a, b);
    const lat0 = (((ll.lat + a.lat + b.lat) / 3) * Math.PI) / 180;
    const kx = 111320 * Math.cos(lat0);
    const ky = 110540;
    const ax = a.lon * kx;
    const ay = a.lat * ky;
    const bx = b.lon * kx;
    const by = b.lat * ky;
    const px = ll.lon * kx;
    const py = ll.lat * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    const q = { lat: (ay + t * dy) / ky, lon: (ax + t * dx) / kx };
    const gap = distance(ll, q);
    if (gap < best.distance) {
      best = { distance: gap, along: walk + d * t, bearing: bearing(a, b) };
    }
    walk += d;
  }
  return best;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const externalSignal = options.signal;
  if (externalSignal?.aborted) controller.abort();
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener?.("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener?.("abort", onExternalAbort);
  }
}

function compressCanvasToDataUrl(source, maxWidth = 720, quality = 0.78) {
  const srcW = source.videoWidth || source.naturalWidth || source.width;
  const srcH = source.videoHeight || source.naturalHeight || source.height;
  if (!srcW || !srcH) return null;
  const scale = Math.min(1, maxWidth / srcW);
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  ctx.drawImage(source, 0, 0, w, h);
  let dataUrl = c.toDataURL("image/jpeg", quality);
  if (dataUrl.length > 640000) dataUrl = c.toDataURL("image/jpeg", 0.56);
  if (dataUrl.length > 640000) dataUrl = c.toDataURL("image/jpeg", 0.38);
  return dataUrl;
}

const SAMPLE_POTHOLE_IMAGES = [
  "/roadassist/assets/samples/pothole-01.jpg",
  "/roadassist/assets/samples/pothole-02.jpg",
  "/roadassist/assets/samples/pothole-03.jpg",
  "/roadassist/assets/samples/pothole-04.jpg",
  "/roadassist/assets/samples/pothole-05.jpg",
  "/roadassist/assets/samples/pothole-06.jpg",
  "/roadassist/assets/samples/pothole-07.jpg",
  "/roadassist/assets/samples/pothole-08.jpg",
  "/roadassist/assets/samples/pothole-09.jpg",
  "/roadassist/assets/samples/pothole-10.jpg",
  "/roadassist/assets/samples/pothole-11.jpg",
  "/roadassist/assets/samples/pothole-12.jpg",
  "/roadassist/assets/samples/pothole-13.jpg",
  "/roadassist/assets/samples/pothole-14.jpg",
];

const SAMPLE_IMAGE_BY_ID = {
  DEMO0001: 0,
  DEMO0002: 1,
  DEMO0003: 2,
  DEMO0004: 3,
  DEMO0006: 4,
  "PH-MH-01": 5,
  "PH-MH-02": 6,
  "PH-MH-03": 7,
  "PH-MH-04": 8,
  "PH-MH-06": 9,
  "PH-MH-07": 10,
  "PH-MH-08": 11,
  "PH-MH-09": 12,
  "PH-MH-10": 13,
};

function photoDataUrl(photo, incidentId = "") {
  if (!photo) {
    const key = String(incidentId || "");
    if (key in SAMPLE_IMAGE_BY_ID) {
      return SAMPLE_POTHOLE_IMAGES[SAMPLE_IMAGE_BY_ID[key]];
    }
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    }
    return SAMPLE_POTHOLE_IMAGES[hash % SAMPLE_POTHOLE_IMAGES.length];
  }
  if (photo.startsWith("data:")) return photo;
  const mime = photo.startsWith("iVBOR")
    ? "image/png"
    : photo.startsWith("UklGR")
    ? "image/webp"
    : "image/jpeg";
  return `data:${mime};base64,${photo}`;
}

(() => {
  // Initialize 3D visual scenes (Mercedes-Benz GLS 580 + Pothole scanner)
  const hero3D = initHero3D($("hero-3d"), {
    onTelemetry: ({ distanceM, status, lane }) => {
      const sEl = $("hero-telem-status");
      const dEl = $("hero-telem-dist");
      const lEl = $("hero-telem-lane");
      if (sEl) {
        sEl.textContent = status === "CLEAR" ? "CLEAR" : status === "CRITICAL" ? "HAZARD LOCK" : "SCAN LOCK";
        sEl.className = `hero-telem-v ${
          status === "CRITICAL" ? "is-critical" : status === "LOCKED" ? "is-locked" : "is-clear"
        }`;
      }
      if (dEl) dEl.textContent = distanceM !== null ? `${distanceM} m` : "— m";
      if (lEl) lEl.textContent = lane || "CENTER";
    },
  });
  document.querySelectorAll(".hero-cam-btn[data-hero-view]").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".hero-cam-btn[data-hero-view]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b === btn))
      );
      hero3D?.setView(btn.dataset.heroView);
    };
  });
  const carPothole3D = initCarPothole3D($("car-pothole-3d"));
  const drivingTwin = initDrivingTwin3D($("twin-3d"));

  document.querySelectorAll(".model-mode-btn[data-model-mode]").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".model-mode-btn[data-model-mode]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b === btn))
      );
      carPothole3D?.setMode(btn.dataset.modelMode);
    };
  });

  // Map initialization
  const LRef = window.L;
  if (LRef?.Icon?.Default) {
    LRef.Icon.Default.mergeOptions({
      iconUrl: "/roadassist/assets/vendor/leaflet/marker-icon.png",
      iconRetinaUrl: "/roadassist/assets/vendor/leaflet/marker-icon-2x.png",
      shadowUrl: "/roadassist/assets/vendor/leaflet/marker-shadow.png",
    });
  }

  function createDestinationMarker(lat, lon) {
    if (!map || !LRef) return null;
    const icon = LRef.divIcon({
      className: "gm-dest-pin",
      iconSize: [30, 40],
      iconAnchor: [15, 40],
      html: `<svg width="30" height="40" viewBox="0 0 30 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M15 0C6.716 0 0 6.716 0 15c0 10.688 15 25 15 25s15-14.312 15-25C30 6.716 23.284 0 15 0Z" fill="#EA4335"/><circle cx="15" cy="15" r="5.5" fill="#FFFFFF"/></svg>`,
    });
    return LRef.marker([lat, lon], { icon }).addTo(map);
  }

  const mapEl = $("map");
  const map = LRef
    ? LRef.map("map", { zoomControl: false }).setView([20.5937, 78.9629], 5)
    : null;

  const streetTiles = map
    ? LRef.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap contributors",
      })
    : null;
  const satelliteTiles = map
    ? LRef.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        {
          maxZoom: 19,
          attribution: "Tiles © Esri",
        }
      )
    : null;

  let currentBaseLayer = streetTiles;
  streetTiles?.addTo(map);

  const routeLayer = map ? LRef.layerGroup().addTo(map) : null;
  const hazardLayer = map ? LRef.layerGroup().addTo(map) : null;

  let tileErrors = 0;
  let mapStyle = "street";
  let showAllPotholes = true;
  let gps = null;
  let gpsAccuracy = null;
  let gpsHeading = null;
  let customOrigin = null; // null => use GPS
  let destination = null;
  let selectedPlace = null;

  let candidateRoutes = []; // array of parsed OSRM route objects
  let selectedRouteIdx = 0;
  let route = null;
  let steps = [];
  let hazards = [];
  let allIncidents = [];
  let dbFilter = "active";
  let dbState = "loading";
  let lastFetchedAt = 0;
  const markerById = new Map();

  let alertFarMeters = 150;
  let alertNearMeters = 50;
  let enableNearAlert = true;

  let watchId = null;
  let voice = true;
  let active = false;
  let pendingAutoRoute = false;
  let pendingStartSpeech = false;
  let progress = 0;
  let lastVoiceAt = 0;
  let lastRerouteAt = 0;
  let announced = {};

  let positionMarker = null;
  let accuracyCircle = null;
  let originMarker = null;
  let destinationMarker = null;
  let droppedPinMarker = null;

  let searchAbort = null;
  let searchSeq = 0;
  let routeAbort = null;
  let routeSeq = 0;
  let routeLoading = false;
  let debounceTimer = null;
  let moveRefreshTimer = null;

  let cameraStream = null;
  let cameraTimer = null;
  let cameraBusy = false;
  let cameraSessionId = 0;
  let lastDetections = [];
  let lastCameraVoiceAt = 0;
  let autoSaveEnabled = true;
  let autoSaveInFlight = false;
  let lastAutoSaveAt = 0;
  let autoSavedCount = 0;
  let autoCleanEnabled = true;
  let autoResolveInFlight = false;
  let autoRemovedCount = 0;
  const autoSavedCoords = [];
  const autoSavedAtById = new Map();
  const clearPassFrames = new Map();
  let pendingReportPhoto = null;
  let reportGpsAccuracy = null;

  const isRejectedOrResolved = (status) => {
    const s = String(status || "").trim().toLowerCase();
    return s === "resolved" || s === "rejected";
  };

  const isVerifiedReport = (h) =>
    String(h?.status || "").trim().toLowerCase() === "verified" && !h?.is_sample;

  const formatReportTime = (iso) => {
    if (!iso) return "Unknown time";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString();
  };

  const formatAccuracy = (acc) =>
    Number.isFinite(Number(acc)) && Number(acc) > 0 ? `±${Math.round(Number(acc))} m` : "Not recorded";

  const formatConfidence = (conf) =>
    Number.isFinite(Number(conf)) ? `${Math.round(Number(conf) * 100)}%` : "N/A";

  function getHazardDistanceInfo(h) {
    const target = { lat: Number(h.latitude), lon: Number(h.longitude) };
    const straightMeters = gps ? distance(gps, target) : null;
    let routeAheadMeters = null;
    let routeStatusText = "";

    if (route && Number.isFinite(h.routeAlong)) {
      const driverAlong = gps ? Math.max(progress, projectToRoute(gps, route.coords).along) : 0;
      const delta = h.routeAlong - driverAlong;
      routeAheadMeters = delta;
      if (delta >= -15) {
        routeStatusText = `Est. ${fmt(Math.max(0, delta))} ahead along route`;
      } else {
        routeStatusText = `Passed (${fmt(Math.abs(delta))} behind on route)`;
      }
    }

    const gpsText =
      straightMeters !== null
        ? `${fmt(straightMeters)} away (straight-line)`
        : "GPS off (straight-line unavailable)";

    return { straightMeters, routeAheadMeters, routeStatusText, gpsText };
  }

  function buildHazardPopupHtml(h) {
    const verified = isVerifiedReport(h);
    const badge = verified
      ? `<span class="hazard-pill-verified">Verified</span>`
      : `<span class="hazard-pill-pending">Pending / Unverified</span>`;
    const distInfo = getHazardDistanceInfo(h);
    const photoSrc = photoDataUrl(h.photo, h.id);
    const photoAlt = h.photo
      ? "Saved pothole evidence photo"
      : "Illustrative pothole reference, not captured at this report";

    return `
      <div style="min-width:205px;font-size:12px;line-height:1.45;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
          <strong>${esc(h.label)}</strong>
          ${badge}
        </div>
        <div><strong>Status:</strong> ${esc(h.status || "Needs review")} · ${esc(h.size_label || "Unknown")}</div>
        <div><strong>Source:</strong> ${esc(h.source || "user-report")}</div>
        <div><strong>Reported:</strong> ${esc(formatReportTime(h.created_at))}</div>
        <div><strong>Location accuracy:</strong> ${esc(formatAccuracy(h.location_accuracy))}</div>
        <div><strong>Confidence:</strong> ${esc(formatConfidence(h.confidence))}</div>
        <div><strong>GPS distance:</strong> ${esc(distInfo.gpsText)}</div>
        ${distInfo.routeStatusText ? `<div><strong>Route:</strong> ${esc(distInfo.routeStatusText)}</div>` : ""}
        ${h.notes ? `<div style="margin-top:4px;color:#334155;">${esc(h.notes)}</div>` : ""}
        <div style="font-size:11px;color:#64748b;margin-top:2px;">${Number(h.latitude).toFixed(5)}, ${Number(h.longitude).toFixed(5)}</div>
        <img alt="${photoAlt}" style="width:100%;max-height:115px;object-fit:cover;margin-top:8px;border-radius:6px" src="${photoSrc}"/>
      </div>
    `;
  }

  const cameraVideo = $("camera-video");
  const cameraOverlay = $("camera-overlay");

  function setStatus(text, isError = false) {
    const el = $("status");
    el.textContent = text;
    el.classList.toggle("error", Boolean(isError));
  }

  function setDbBadge(text, mode = "default") {
    const badge = $("db-badge");
    badge.textContent = text;
    badge.className =
      "gm-chip db-chip" + (mode === "live" ? " live" : mode === "warn" ? " warn" : "");
  }

  // Drawer helpers
  function openDrawer(mode = "place") {
    $("gm-drawer").hidden = false;
    $("gmaps-shell").classList.add("drawer-open");
    $("drawer-toggle-btn").setAttribute("aria-expanded", "true");
    const isDir = mode === "directions";
    $("tab-place-btn").setAttribute("aria-pressed", String(!isDir));
    $("tab-directions-btn").setAttribute("aria-pressed", String(isDir));
    $("drawer-place-view").hidden = isDir;
    $("drawer-directions-view").hidden = !isDir;
  }

  function closeDrawer() {
    $("gm-drawer").hidden = true;
    $("gmaps-shell").classList.remove("drawer-open");
    $("drawer-toggle-btn").setAttribute("aria-expanded", "false");
  }

  function switchSubtab(tab) {
    const isSteps = tab === "steps";
    $("subtab-steps").setAttribute("aria-selected", String(isSteps));
    $("subtab-hazards").setAttribute("aria-selected", String(!isSteps));
    $("steps").hidden = !isSteps;
    $("hazards").hidden = isSteps;
  }

  // Tile retry and ResizeObserver
  function bindTileEvents(layer) {
    if (!layer) return;
    layer.on("tileerror", () => {
      tileErrors++;
      if (tileErrors >= 4) {
        if (mapStyle === "satellite") {
          setMapStyle("street");
          setStatus("Satellite tiles unavailable; switched back to Street view.", true);
        } else {
          $("map-feedback").hidden = false;
        }
      }
    });
    layer.on("tileload", () => {
      tileErrors = 0;
      $("map-feedback").hidden = true;
    });
  }
  bindTileEvents(streetTiles);
  bindTileEvents(satelliteTiles);

  function setMapStyle(style) {
    mapStyle = style;
    document.querySelectorAll("[data-map-style]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.mapStyle === style))
    );
    mapEl.classList.toggle("map-theme-dark", style === "dark");
    if (!map) return;
    const targetLayer = style === "satellite" ? satelliteTiles : streetTiles;
    if (currentBaseLayer !== targetLayer) {
      if (currentBaseLayer) map.removeLayer(currentBaseLayer);
      currentBaseLayer = targetLayer;
      currentBaseLayer?.addTo(map);
    }
    tileErrors = 0;
  }

  $("map-retry").onclick = () => {
    tileErrors = 0;
    $("map-feedback").hidden = true;
    currentBaseLayer?.redraw();
    map?.invalidateSize({ pan: false });
  };

  const refreshMapSize = () =>
    requestAnimationFrame(() => map?.invalidateSize({ pan: false, debounceMoveend: true }));
  if ("ResizeObserver" in window && $("gmaps-shell")) {
    new ResizeObserver(refreshMapSize).observe($("gmaps-shell"));
  }
  window.addEventListener("resize", refreshMapSize);

  function setPositionMarker(latlng, accuracyMeters = 25) {
    if (!map || !LRef) return;
    if (!accuracyCircle) {
      accuracyCircle = LRef.circle(latlng, {
        radius: Math.min(accuracyMeters, 150),
        color: "#1a73e8",
        weight: 1,
        fillColor: "#1a73e8",
        fillOpacity: 0.14,
      }).addTo(map);
    } else {
      accuracyCircle.setLatLng(latlng);
      accuracyCircle.setRadius(Math.min(accuracyMeters || 25, 150));
    }

    if (!positionMarker) {
      positionMarker = LRef.circleMarker(latlng, {
        radius: 8,
        color: "#ffffff",
        weight: 3,
        fillColor: "#1a73e8",
        fillOpacity: 1,
        pane: "markerPane",
      }).addTo(map);
    }
    positionMarker.setLatLng(latlng);
    $("recenter-fab").classList.add("gps-active");
  }

  function speak(text) {
    if (!voice || !("speechSynthesis" in window)) return false;
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending || Date.now() - lastVoiceAt < 1800) {
      return false;
    }
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-IN";
      u.rate = 1;
      synth.speak(u);
      lastVoiceAt = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  function focusReportOnMap(h) {
    if (!h || !map) return;
    $("navigator").scrollIntoView({ behavior: "smooth" });
    map.setView([Number(h.latitude), Number(h.longitude)], 17);
    const marker = markerById.get(String(h.id));
    if (marker) {
      marker.setPopupContent(buildHazardPopupHtml(h));
      marker.openPopup();
    }
  }

  function drawHazards() {
    hazardLayer?.clearLayers();
    markerById.clear();

    const activeAll = allIncidents.filter((h) => !isRejectedOrResolved(h.status));
    $("active-pothole-badge").textContent = activeAll.length;
    $("hazard-count").textContent = route ? hazards.length : activeAll.length;

    const onRouteIds = new Set((hazards || []).map((x) => String(x.id)));
    const listToShowOnMap = route
      ? showAllPotholes
        ? activeAll
        : hazards
      : showAllPotholes
      ? activeAll
      : [];

    if (map && LRef && hazardLayer) {
      for (const h of listToShowOnMap) {
        const onRoute = route && onRouteIds.has(String(h.id));
        const verified = isVerifiedReport(h);

        // Emphasize reports within 150 m of route geometry with an outer ring
        if (onRoute) {
          LRef.circleMarker([h.latitude, h.longitude], {
            radius: 15,
            color: "#ef4444",
            weight: 2,
            fillColor: "#ef4444",
            fillOpacity: 0.18,
            interactive: false,
          }).addTo(hazardLayer);
        }

        const marker = LRef.circleMarker([h.latitude, h.longitude], {
          radius: onRoute ? 10 : route ? 6 : 8,
          color: verified ? "#ffffff" : "#78350f",
          weight: onRoute ? 3 : 2,
          fillColor: verified ? "#2563eb" : "#f59e0b",
          fillOpacity: onRoute || !route ? 1 : 0.48,
        }).addTo(hazardLayer);

        if (onRoute) marker.bringToFront();

        marker.bindPopup(() => buildHazardPopupHtml(h));
        markerById.set(String(h.id), marker);
      }
    }
    renderHazards();
    syncTwinNearest();
  }

  function syncTwinNearest() {
    const nearby = [];
    const seenIds = new Set();

    // 1. Check route hazards and all active DB incidents within 150 m of GPS
    if (gps) {
      const pool = [...(hazards || []), ...(allIncidents || [])];
      for (const h of pool) {
        if (!h || isRejectedOrResolved(h.status)) continue;
        const key = String(h.id ?? `${h.latitude},${h.longitude}`);
        if (seenIds.has(key)) continue;
        seenIds.add(key);
        const d = distance(gps, { lat: Number(h.latitude), lon: Number(h.longitude) });
        if (Number.isFinite(d) && d <= 150) {
          nearby.push({
            distanceM: d,
            lateralOffset: 0.3,
            label: h.label || "Pothole",
            source: "map",
          });
        }
      }
    }

    // 2. Include live camera / sample pothole detections within 150 m (exclude Manhole classId === 1)
    if (Array.isArray(lastDetections) && lastDetections.length) {
      for (const det of lastDetections) {
        if (det?.classId === 1) continue;
        if (Number.isFinite(det?.distanceM) && det.distanceM <= 150) {
          nearby.push({
            distanceM: det.distanceM,
            lateralOffset: Number.isFinite(det.lateralOffset) ? det.lateralOffset : 0,
            label: "Camera Pothole",
            source: det.detectorSource || "camera",
          });
        }
      }
    }

    nearby.sort((a, b) => a.distanceM - b.distanceM);
    const minD = nearby.length ? nearby[0].distanceM : Infinity;

    drivingTwin?.setState({
      driving: active,
      nearestHazardMeters: minD,
      hazards: nearby.slice(0, 3),
    });
    carPothole3D?.updateIncidents(nearby.slice(0, 3));

    const pip = $("twin-pip");
    const badge = pip?.querySelector(".twin-badge");
    if (pip && badge) {
      if (Number.isFinite(minD) && minD <= 150) {
        pip.classList.add("has-hazard");
        badge.textContent = `⚠ POTHOLE ${Math.max(1, Math.round(minD))} m`;
      } else {
        pip.classList.remove("has-hazard");
        badge.textContent = "LIVE 3D CAR";
      }
    }
  }

  function renderHazards() {
    const box = $("hazards");
    if (dbState === "loading" && !allIncidents.length) {
      box.innerHTML = `<div class="empty">Loading saved pothole reports…</div>`;
      return;
    }
    if (dbState === "error" && !allIncidents.length) {
      box.innerHTML = `<div class="empty">Database error: could not load saved pothole reports.</div>`;
      return;
    }

    if (!route) {
      const activeList = allIncidents.filter((h) => !isRejectedOrResolved(h.status));
      if (!activeList.length) {
        box.innerHTML = `<div class="empty">No active pothole reports in the database yet.</div>`;
        return;
      }
      const bounds = map?.getBounds();
      const inView = bounds
        ? activeList.filter((h) => bounds.contains([Number(h.latitude), Number(h.longitude)]))
        : activeList;
      const list = inView.length ? inView : activeList;
      box.innerHTML =
        `<div class="empty" style="margin-bottom:8px;">Showing ${inView.length} report(s) in current map view (${activeList.length} active total). Preview a route to filter within 150 m.</div>` +
        list
          .slice(0, 20)
          .map((h) => renderHazardCardHtml(h))
          .join("");
      bindHazardCardClicks(box, list);
      return;
    }

    if (!hazards.length) {
      box.innerHTML = `<div class="empty">No active pothole reports are stored within 150 m of this route.</div>`;
      return;
    }

    box.innerHTML = hazards.map((h) => renderHazardCardHtml(h)).join("");
    bindHazardCardClicks(box, hazards);
  }

  function renderHazardCardHtml(h) {
    const verified = isVerifiedReport(h);
    const distInfo = getHazardDistanceInfo(h);
    const photo = photoDataUrl(h.photo, h.id);
    const photoAlt = h.photo
      ? "Saved pothole evidence photo"
      : "Illustrative pothole reference photo, not captured at this report";
    const rightDist = distInfo.routeStatusText
      ? distInfo.routeStatusText
      : distInfo.gpsText;

    return `
      <button type="button" class="hazard" data-id="${esc(h.id)}">
        <div class="hazard-head">
          <div>
            <div class="hazard-name">${esc(h.label)} ${
              verified
                ? '<span class="hazard-pill-verified">Verified</span>'
                : '<span class="hazard-pill-pending">Pending</span>'
            }</div>
            <div class="hazard-sub">${esc(h.size_label || "Unknown size")} · ${esc(h.status)}</div>
          </div>
          <div class="hazard-distance">${esc(rightDist)}</div>
        </div>
        <img class="hazard-photo" src="${photo}" alt="${photoAlt}" loading="lazy" />
        <div class="hazard-note">
          <div><strong>Source:</strong> ${esc(h.source || "user-report")} · <strong>Conf:</strong> ${esc(formatConfidence(h.confidence))}</div>
          <div><strong>Reported:</strong> ${esc(formatReportTime(h.created_at))}</div>
          <div><strong>Accuracy:</strong> ${esc(formatAccuracy(h.location_accuracy))} · <strong>GPS:</strong> ${esc(distInfo.gpsText)}</div>
          ${h.notes ? `<div style="margin-top:3px;">${esc(h.notes)}</div>` : ""}
        </div>
      </button>
    `;
  }

  function bindHazardCardClicks(container, list) {
    container.querySelectorAll(".hazard").forEach((el) => {
      el.onclick = () => {
        const h = list.find((x) => String(x.id) === el.dataset.id);
        if (h) focusReportOnMap(h);
      };
    });
  }

  function renderDatabaseStateBanner(errorMsg = "") {
    const banner = $("db-state-banner");
    if (dbState === "loading") {
      banner.className = "db-state-banner";
      banner.textContent = "Loading saved pothole reports from Neon database…";
      banner.hidden = false;
    } else if (dbState === "stale") {
      const timeStr = lastFetchedAt ? new Date(lastFetchedAt).toLocaleTimeString() : "earlier";
      banner.className = "db-state-banner stale";
      banner.innerHTML = `<span>Showing cached reports from ${esc(timeStr)} — live refresh failed (${esc(errorMsg)}).</span><button type="button" class="btn" style="min-height:34px;padding:0 12px;" id="db-retry-inline">Retry</button>`;
      banner.hidden = false;
      $("db-retry-inline").onclick = () => loadHazards(dbFilter === "all");
    } else if (dbState === "error") {
      const cleanErr = String(errorMsg || "Unable to reach server").replace(/\.+$/, "");
      banner.className = "db-state-banner error";
      banner.innerHTML = `<span>Database unavailable: ${esc(cleanErr)}.</span><button type="button" class="btn" style="min-height:34px;padding:0 12px;" id="db-retry-inline">Retry</button>`;
      banner.hidden = false;
      $("db-retry-inline").onclick = () => loadHazards(dbFilter === "all");
    } else {
      banner.hidden = true;
    }
  }

  function renderDatabaseGrid() {
    const grid = $("db-grid");
    if (dbState === "loading" && !allIncidents.length) {
      grid.innerHTML = `<div class="empty" style="color:#cbd5e1;border-color:rgba(148,163,184,0.3)">Loading saved pothole reports…</div>`;
      return;
    }
    if (dbState === "error" && !allIncidents.length) {
      grid.innerHTML = `<div class="empty" style="color:#fecdd3;border-color:rgba(244,63,94,0.4)">Unable to load reports from database. Configure <code>DATABASE_URL</code> and verify <code>db/schema.sql</code>.</div>`;
      return;
    }

    const filtered = allIncidents.filter((h) => {
      if (dbFilter === "route") {
        if (!route) return false;
        return hazards.some((rh) => String(rh.id) === String(h.id));
      }
      if (dbFilter === "active") return !isRejectedOrResolved(h.status);
      if (dbFilter === "pending") return !isRejectedOrResolved(h.status) && !isVerifiedReport(h);
      if (dbFilter === "Verified") return isVerifiedReport(h);
      if (dbFilter === "all") return true;
      return h.status === dbFilter;
    });

    if (!filtered.length) {
      grid.innerHTML =
        dbFilter === "route" && !route
          ? `<div class="empty" style="color:#cbd5e1;border-color:rgba(148,163,184,0.3)">Enter a route in Directions (e.g. Pithampur to Mhow) to see saved potholes within 150 m of that route.</div>`
          : `<div class="empty" style="color:#cbd5e1;border-color:rgba(148,163,184,0.3)">No pothole reports match this filter. Click "+ Report Pothole" while stopped or as a passenger to add one.</div>`;
      return;
    }

    const onRouteIdSet = new Set((hazards || []).map((x) => String(x.id)));
    grid.innerHTML = filtered
      .map((h) => {
        const verified = isVerifiedReport(h);
        const onRoute = route && onRouteIdSet.has(String(h.id));
        const distInfo = getHazardDistanceInfo(h);
        const photo = photoDataUrl(h.photo, h.id);
        const alt = h.photo ? "Saved pothole evidence photo" : "Illustrative pothole reference image";
        const statusCls = verified ? "live" : "warn";

        return `
          <article class="db-card">
            <img src="${photo}" alt="${alt}" loading="lazy" />
            <div class="db-card-body">
              <div class="db-card-top">
                <div>
                  <strong style="font-size:15px">${esc(h.label)}</strong>
                  <div class="hazard-sub" style="color:#94a3b8">${esc(h.size_label)} · Conf ${esc(formatConfidence(h.confidence))}</div>
                </div>
                <span class="pill ${statusCls}">${verified ? "Verified" : esc(h.status || "Pending")}</span>
              </div>
              ${onRoute ? `<div class="hazard-sub" style="color:#fda4af;font-weight:700;">On current route (within 150 m)</div>` : ""}
              <div class="hazard-sub" style="color:#cbd5e1"><strong>Source:</strong> ${esc(h.source || "user-report")}</div>
              <div class="hazard-sub" style="color:#94a3b8"><strong>Reported:</strong> ${esc(formatReportTime(h.created_at))}</div>
              <div class="hazard-sub" style="color:#94a3b8"><strong>Accuracy:</strong> ${esc(formatAccuracy(h.location_accuracy))} · ${esc(distInfo.gpsText)}</div>
              ${distInfo.routeStatusText ? `<div class="hazard-sub" style="color:#93c5fd">${esc(distInfo.routeStatusText)}</div>` : ""}
              <div class="hazard-sub" style="color:#cbd5e1">${esc(h.notes || "No extra road notes.")}</div>
              <div class="hazard-sub" style="color:#94a3b8">${Number(h.latitude).toFixed(5)}, ${Number(h.longitude).toFixed(5)}</div>
              <div class="db-card-actions">
                <button type="button" data-action="locate" data-id="${esc(h.id)}">Show on Map</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll("button[data-action='locate']").forEach((btn) => {
      btn.onclick = () => {
        const item = allIncidents.find((x) => String(x.id) === btn.dataset.id);
        if (item) focusReportOnMap(item);
      };
    });
  }

  async function loadHazards(includeResolved = false, { quiet = false } = {}) {
    if (!quiet || !allIncidents.length) {
      dbState = "loading";
      setDbBadge("Loading DB…");
      renderDatabaseStateBanner();
      if (!allIncidents.length) {
        renderHazards();
        renderDatabaseGrid();
      }
    }

    try {
      const qs = includeResolved ? "?include_resolved=true" : "";
      const r = await fetchWithTimeout(`/api/incidents${qs}`, {}, 10000);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Database unavailable");
      allIncidents = j.incidents || [];
      lastFetchedAt = Date.now();
      dbState = "ready";

      if (route) {
        hazards = allIncidents
          .filter((h) => !isRejectedOrResolved(h.status))
          .map((h) => {
            const n = projectToRoute({ lat: Number(h.latitude), lon: Number(h.longitude) }, route.coords);
            return { ...h, routeGap: n.distance, routeAlong: n.along };
          })
          .filter((h) => h.routeGap <= 150);
      } else {
        hazards = [];
      }

      const activeCount = allIncidents.filter((h) => !isRejectedOrResolved(h.status)).length;
      setDbBadge(`Neon DB · ${activeCount}`, "live");
      $("globe-pin-count").textContent = `${activeCount} active Neon incident(s)`;
      renderDatabaseStateBanner();
      drawHazards();
      renderDatabaseGrid();
    } catch (e) {
      if (allIncidents.length) {
        dbState = "stale";
        setDbBadge("DB stale", "warn");
        renderDatabaseStateBanner(e.message);
        drawHazards();
        renderDatabaseGrid();
      } else {
        dbState = "error";
        setDbBadge("DB error", "warn");
        renderDatabaseStateBanner(e.message);
        renderHazards();
        renderDatabaseGrid();
      }
    }
  }

  // Nominatim Search & Autocomplete (supports main search bar, origin input, dest input)
  async function queryNominatim(query, signal) {
    const u = new URL("https://nominatim.openstreetmap.org/search");
    u.searchParams.set("format", "jsonv2");
    u.searchParams.set("limit", "6");
    u.searchParams.set("addressdetails", "1");
    u.searchParams.set("q", query);
    const r = await fetchWithTimeout(
      u,
      { headers: { Accept: "application/json" }, signal },
      12000
    );
    if (!r.ok) throw new Error("Place search service did not respond.");
    return r.json();
  }

  function renderAutocomplete(boxEl, places, onPick) {
    if (!places.length) {
      boxEl.innerHTML = `<div class="gm-ac-item"><span class="gm-ac-pin">${ICONS.search}</span><div><div class="gm-ac-main">No matching places</div><div class="gm-ac-sub">Try a fuller address or city name</div></div></div>`;
      boxEl.hidden = false;
      return;
    }
    boxEl.innerHTML = places
      .map((p, i) => {
        const parts = String(p.display_name || "").split(",");
        const main = parts[0]?.trim() || p.display_name;
        const sub = parts.slice(1, 4).join(",").trim();
        return `
          <button type="button" class="gm-ac-item" role="option" data-index="${i}">
            <span class="gm-ac-pin" aria-hidden="true">${ICONS.pin}</span>
            <div>
              <div class="gm-ac-main">${esc(main)}</div>
              <div class="gm-ac-sub">${esc(sub)}</div>
            </div>
          </button>
        `;
      })
      .join("");
    boxEl.hidden = false;
    boxEl.querySelectorAll(".gm-ac-item[data-index]").forEach((el) => {
      el.onclick = () => {
        const p = places[Number(el.dataset.index)];
        boxEl.hidden = true;
        onPick({
          lat: Number(p.lat),
          lon: Number(p.lon),
          name: p.display_name,
          shortName: String(p.display_name || "").split(",")[0]?.trim() || p.display_name,
        });
      };
    });
  }

  async function runAutocomplete(inputEl, boxEl, onPick) {
    const q = inputEl.value.trim();
    if (q.length < 2) {
      boxEl.hidden = true;
      return;
    }
    searchAbort?.abort();
    searchAbort = new AbortController();
    const mySeq = ++searchSeq;
    boxEl.hidden = false;
    boxEl.innerHTML = `<div class="gm-ac-item"><span class="gm-ac-pin">${ICONS.clock}</span><div><div class="gm-ac-main">Searching…</div></div></div>`;
    try {
      const places = await queryNominatim(q, searchAbort.signal);
      if (mySeq !== searchSeq) return;
      renderAutocomplete(boxEl, places, onPick);
    } catch (e) {
      if (e.name === "AbortError" && mySeq !== searchSeq) return;
      const msg = e.name === "AbortError" ? "Search timed out." : e.message;
      boxEl.innerHTML = `<div class="gm-ac-item"><span class="gm-ac-pin">${ICONS.warning}</span><div><div class="gm-ac-main">${esc(msg)}</div></div></div>`;
    }
  }

  function selectPlace(place, { fly = true } = {}) {
    searchAbort?.abort();
    searchSeq++;
    selectedPlace = place;
    destination = place;
    $("results").hidden = true;
    $("origin-results").hidden = true;
    $("dest-results").hidden = true;
    $("destination").value = place.shortName || place.name;
    $("search-clear").hidden = false;
    $("dest-input").value = place.shortName || place.name;
    $("destination-title").textContent = place.shortName || place.name;
    const distFromGps = gps ? ` · ${fmt(distance(gps, place))} from you` : "";
    $("place-coords").textContent = `${place.name} (${place.lat.toFixed(5)}, ${place.lon.toFixed(5)})${distFromGps}`;
    $("place-start-btn").disabled = false;
    $("start-button").disabled = false;

    if (map && LRef) {
      if (fly) map.setView([place.lat, place.lon], Math.max(map.getZoom(), 15));
      destinationMarker?.remove();
      destinationMarker = createDestinationMarker(place.lat, place.lon);
      droppedPinMarker?.remove();
      droppedPinMarker = null;
    }

    openDrawer("place");
    setStatus(`Selected: ${place.shortName || place.name}`);
  }

  // Map moveend -> refresh visible area counts & stale cache
  if (map) {
    map.on("moveend", () => {
      clearTimeout(moveRefreshTimer);
      moveRefreshTimer = setTimeout(() => {
        if (!route) renderHazards();
        if (Date.now() - lastFetchedAt > 25000 && dbState !== "loading") {
          loadHazards(dbFilter === "all", { quiet: true });
        }
      }, 650);
    });
  }

  // Click anywhere on map -> drop pin & reverse-geocode (Google Maps tap-to-inspect!)
  if (map) {
    map.on("click", async (e) => {
      if (active) return;
      const lat = e.latlng.lat;
      const lon = e.latlng.lng;
      const fallbackPlace = {
        lat,
        lon,
        name: `Dropped Pin (${lat.toFixed(5)}, ${lon.toFixed(5)})`,
        shortName: `Dropped Pin`,
      };
      if (LRef) {
        droppedPinMarker?.remove();
        droppedPinMarker = LRef.circleMarker([lat, lon], {
          radius: 9,
          color: "#ffffff",
          weight: 3,
          fillColor: "#ea4335",
          fillOpacity: 1,
        }).addTo(map);
      }
      selectPlace(fallbackPlace, { fly: false });

      try {
        const u = new URL("https://nominatim.openstreetmap.org/reverse");
        u.searchParams.set("format", "jsonv2");
        u.searchParams.set("lat", String(lat));
        u.searchParams.set("lon", String(lon));
        const r = await fetchWithTimeout(u, { headers: { Accept: "application/json" } }, 6000);
        if (r.ok) {
          const data = await r.json();
          if (data?.display_name && selectedPlace?.lat === lat && selectedPlace?.lon === lon) {
            const shortName = String(data.display_name).split(",")[0]?.trim() || "Dropped Pin";
            selectPlace({ lat, lon, name: data.display_name, shortName }, { fly: false });
          }
        }
      } catch {
        // Keep coordinate fallback cleanly
      }
    });
  }

  // OSRM Multi-Route Calculation (alternatives=true)
  function renderRouteAlternatives() {
    const box = $("route-alternatives");
    if (!candidateRoutes.length) {
      box.innerHTML = "";
      return;
    }

    box.innerHTML = candidateRoutes
      .map((cand, idx) => {
        const isSel = idx === selectedRouteIdx;
        const hCount = cand.hazards.length;
        const tag =
          hCount === 0
            ? `<span class="gm-hazard-tag clear">0 potholes · Clear</span>`
            : `<span class="gm-hazard-tag warn">${hCount} pothole${hCount === 1 ? "" : "s"}</span>`;
        const label = idx === 0 ? "Fastest route" : `Alternative ${idx}`;
        return `
          <button type="button" class="gm-alt-card" data-route-idx="${idx}" aria-pressed="${isSel}">
            <div>
              <div class="gm-alt-dur">${fmtDuration(cand.duration)} <span style="font-size:12px;font-weight:600;color:#64748b">· ${label}</span></div>
              <div class="gm-alt-dist">${fmt(cand.distance)} · Arrive ~${fmtArrival(cand.duration)}</div>
            </div>
            ${tag}
          </button>
        `;
      })
      .join("");

    box.querySelectorAll(".gm-alt-card").forEach((el) => {
      el.onclick = () => applySelectedRoute(Number(el.dataset.routeIdx), { fit: true });
    });
  }

  function applySelectedRoute(idx, { fit = false } = {}) {
    if (!candidateRoutes[idx]) return;
    selectedRouteIdx = idx;
    const chosen = candidateRoutes[idx];

    route = {
      coords: chosen.coords,
      origin: chosen.origin,
      duration: chosen.duration,
      distance: chosen.distance,
    };
    steps = chosen.steps.map((s) => ({ ...s, voiceStage: 0 }));
    hazards = chosen.hazards;
    progress = 0;
    announced = {};

    if (map && LRef && routeLayer) {
      routeLayer.clearLayers();

      // Draw unselected alternatives first so active route sits on top
      candidateRoutes.forEach((cand, i) => {
        if (i === selectedRouteIdx) return;
        const poly = LRef.polyline(
          cand.coords.map((c) => [c.lat, c.lon]),
          { color: "#64748b", weight: 6, opacity: 0.72 }
        ).addTo(routeLayer);
        poly.on("click", (ev) => {
          LRef.DomEvent.stopPropagation(ev);
          applySelectedRoute(i);
        });

        const mid = cand.coords[Math.floor(cand.coords.length / 2)];
        if (mid) {
          const pill = LRef.marker([mid.lat, mid.lon], {
            icon: LRef.divIcon({
              className: "gm-route-pill-icon",
              iconSize: [0, 0],
              html: `<div class="gm-route-pill">${fmtDuration(cand.duration)} · ${cand.hazards.length}⚠</div>`,
            }),
          }).addTo(routeLayer);
          pill.on("click", (ev) => {
            LRef.DomEvent.stopPropagation(ev);
            applySelectedRoute(i);
          });
        }
      });

      // Selected primary Google-blue route with dark outline casing
      LRef.polyline(
        chosen.coords.map((c) => [c.lat, c.lon]),
        { color: "#1558b0", weight: 10, opacity: 0.9 }
      ).addTo(routeLayer);
      LRef.polyline(
        chosen.coords.map((c) => [c.lat, c.lon]),
        { color: "#1a73e8", weight: 6, opacity: 0.98 }
      ).addTo(routeLayer);

      const midSel = chosen.coords[Math.floor(chosen.coords.length / 2)];
      if (midSel) {
        LRef.marker([midSel.lat, midSel.lon], {
          icon: LRef.divIcon({
            className: "gm-route-pill-icon",
            iconSize: [0, 0],
            html: `<div class="gm-route-pill selected">${fmtDuration(chosen.duration)}</div>`,
          }),
        }).addTo(routeLayer);
      }

      originMarker?.remove();
      originMarker = LRef.circleMarker([chosen.origin.lat, chosen.origin.lon], {
        radius: 7,
        color: "#0f9d58",
        weight: 3,
        fillColor: "#ffffff",
        fillOpacity: 1,
      }).addTo(routeLayer);

      destinationMarker?.remove();
      destinationMarker = createDestinationMarker(destination.lat, destination.lon);

      if (fit) {
        map.fitBounds(LRef.latLngBounds(chosen.coords.map((c) => [c.lat, c.lon])).pad(0.16));
      }
    }

    $("route-meta").textContent = `${fmtDuration(chosen.duration)} (${fmt(chosen.distance)}) · Arrive ~${fmtArrival(chosen.duration)} · ${hazards.length} pothole(s) within 150 m`;
    $("start-button").disabled = false;
    $("place-start-btn").disabled = false;

    renderRouteAlternatives();
    renderSteps();
    drawHazards();
    renderDatabaseGrid();
    setStatus(
      `${candidateRoutes.length} route option(s) · Selected route has ${hazards.length} pothole(s) within 150 m.`
    );
    if (active) updateGuidance();
  }

  async function buildRoute({ fit = true } = {}) {
    if (!destination) {
      setStatus("Select a destination first.", true);
      openDrawer("directions");
      return;
    }

    const origin = customOrigin || gps;
    if (!origin) {
      locateAndRoute();
      return;
    }

    routeAbort?.abort();
    routeAbort = new AbortController();
    const mySeq = ++routeSeq;

    routeLoading = true;
    $("route-button").disabled = true;
    openDrawer("directions");
    setStatus("Calculating route alternatives via OSRM…");

    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=full&geometries=geojson&steps=true&alternatives=true`;
      const r = await fetchWithTimeout(url, { signal: routeAbort.signal }, 15000);
      const j = await r.json();
      if (mySeq !== routeSeq) return;
      if (!r.ok || j.code !== "Ok" || !j.routes?.length) {
        throw new Error("No driving route was found between these points.");
      }

      const activeIncidents = allIncidents.filter((h) => !isRejectedOrResolved(h.status));
      candidateRoutes = j.routes.slice(0, 3).map((routeData) => {
        const coords = routeData.geometry.coordinates.map((c) => ({ lon: c[0], lat: c[1] }));
        const parsedSteps = (routeData.legs || [])
          .flatMap((l) => l.steps || [])
          .map((s) => ({
            ...s,
            voiceStage: 0,
            loc: s.maneuver?.location
              ? { lat: s.maneuver.location[1], lon: s.maneuver.location[0] }
              : { ...origin },
            routeAlong: projectToRoute(
              {
                lat: s.maneuver?.location?.[1] ?? origin.lat,
                lon: s.maneuver?.location?.[0] ?? origin.lon,
              },
              coords
            ).along,
          }))
          .filter((s) => s.maneuver?.type !== "depart");

        const routeHazards = activeIncidents
          .map((h) => {
            const n = projectToRoute({ lat: Number(h.latitude), lon: Number(h.longitude) }, coords);
            return { ...h, routeGap: n.distance, routeAlong: n.along };
          })
          .filter((h) => h.routeGap <= 150);

        return {
          coords,
          origin: { ...origin },
          distance: routeData.distance,
          duration: routeData.duration,
          steps: parsedSteps,
          hazards: routeHazards,
        };
      });

      applySelectedRoute(0, { fit });
    } catch (e) {
      if (e.name === "AbortError" && mySeq !== routeSeq) return;
      const msg = e.name === "AbortError" ? "Routing request timed out." : e.message;
      setStatus(`Route could not be built: ${msg}`, true);
    } finally {
      if (mySeq === routeSeq) {
        routeLoading = false;
        $("route-button").disabled = false;
      }
    }
  }

  function renderSteps() {
    const box = $("steps");
    if (!steps.length) {
      box.innerHTML = `<div class="empty">No turn instructions available for this route.</div>`;
      return;
    }
    box.innerHTML = steps
      .map(
        (s, i) => `
          <button type="button" class="gm-step-row" data-step-idx="${i}">
            <span class="gm-step-icon" aria-hidden="true">${maneuverIconSvg(s)}</span>
            <span>${esc(maneuver(s))}</span>
            <span class="gm-step-dist">${fmt(s.distance || 0)}</span>
          </button>
        `
      )
      .join("");

    box.querySelectorAll(".gm-step-row").forEach((row) => {
      row.onclick = () => {
        const s = steps[Number(row.dataset.stepIdx)];
        if (s?.loc && map) {
          map.setView([s.loc.lat, s.loc.lon], 17);
        }
      };
    });
  }

  function locateAndRoute() {
    if (!navigator.geolocation) {
      setStatus("Live location is needed. Enter a custom Start location in Directions.", true);
      openDrawer("directions");
      return;
    }
    setStatus("Waiting for GPS location to build your route…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        updatePosition(p);
        $("origin-input").value = "Your location (GPS)";
        buildRoute();
      },
      () => {
        setStatus("Allow location access or type a custom Start address in Directions.", true);
        openDrawer("directions");
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  function locate() {
    if (!navigator.geolocation) {
      setStatus("This device does not provide geolocation.", true);
      return;
    }
    setStatus("Locking your GPS location…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        updatePosition(p);
        map?.setView([gps.lat, gps.lon], 16);
        setStatus("Centered on your current location.");
      },
      () => setStatus("Location permission was denied or is unavailable.", true),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
  }

  function updateGuidance() {
    if (!gps || !active || !route) return;
    const n = projectToRoute(gps, route.coords);
    progress = Math.max(progress, n.along);

    // Smart throttled off-route recalculation (> 75m off route)
    if (n.distance > 75 && Date.now() - lastRerouteAt > 15000 && !routeLoading) {
      lastRerouteAt = Date.now();
      customOrigin = null;
      setStatus("Off route — recalculating directions…");
      buildRoute({ fit: false });
      return;
    }

    const remainingDist = Math.max(0, (route.distance || 0) - progress);
    const ratio = route.distance ? remainingDist / route.distance : 1;
    const remainingSecs = Math.max(0, (route.duration || 0) * ratio);
    $("eta-primary").textContent = `${fmtDuration(remainingSecs)} (${fmt(remainingDist)})`;
    $("eta-sub").textContent = `Arrive ~${fmtArrival(remainingSecs)} · ${hazards.length} route pothole(s)`;

    const idx = steps.findIndex((s) => s.routeAlong > progress + 10);
    if (idx === -1) {
      $("banner-icon").innerHTML = ICONS.arrive;
      $("banner-next-hint").textContent = "ARRIVING";
      $("banner-text").textContent = "You have arrived at your destination";
      $("banner-distance").textContent = "";
      return;
    }
    const step = steps[idx];
    const nextStep = steps[idx + 1];
    const d = Math.max(0, step.routeAlong - progress);
    $("banner-icon").innerHTML = maneuverIconSvg(step);
    $("banner-text").textContent = maneuver(step);
    $("banner-distance").textContent = fmt(d);
    $("banner-next-hint").textContent = nextStep
      ? `THEN ${maneuver(nextStep).toUpperCase()}`
      : "NEXT DIRECTION";

    if (
      ![
        "turn",
        "fork",
        "merge",
        "roundabout",
        "rotary",
        "roundabout turn",
        "exit roundabout",
        "exit rotary",
        "off ramp",
        "on ramp",
        "exit",
        "arrive",
        "endofroad",
        "end of road",
      ].includes(step.maneuver?.type)
    ) {
      return;
    }
    const stage = d <= 45 ? 3 : d <= 180 ? 2 : d <= 500 ? 1 : 0;
    if (stage > step.voiceStage) {
      const text =
        stage === 3
          ? `Turn now. ${maneuver(step)}.`
          : `In ${stage === 1 ? "500" : "200"} meters, ${maneuver(step)}.`;
      if (speak(text)) step.voiceStage = stage;
    }
  }

  function updatePosition(pos) {
    gps = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    gpsAccuracy = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
    if (Number.isFinite(pos.coords.heading) && pos.coords.heading >= 0) {
      gpsHeading = pos.coords.heading;
    }
    setPositionMarker([gps.lat, gps.lon], gpsAccuracy ?? 25);

    if (active) {
      map?.panTo([gps.lat, gps.lon], { animate: true, duration: 0.25 });
      if (pendingStartSpeech) {
        pendingStartSpeech = false;
        if (!("speechSynthesis" in window)) {
          setStatus("Turn-by-turn navigation active (voice synthesis unavailable on this browser).");
        } else {
          speak("RoadAssist navigation started. Spoken route and pothole alerts are on.");
          setStatus("Turn-by-turn navigation active. Keep eyes on the road.");
        }
      }
    }

    if (pendingAutoRoute && destination && !route) {
      pendingAutoRoute = false;
      buildRoute({ fit: false });
    }

    renderHazards();
    for (const [id, marker] of markerById.entries()) {
      if (marker.isPopupOpen?.()) {
        const h = allIncidents.find((x) => String(x.id) === id);
        if (h) marker.setPopupContent(buildHazardPopupHtml(h));
      }
    }
    syncTwinNearest();

    if (active) {
      updateGuidance();
      if (route) {
        const along = Math.max(progress, projectToRoute(gps, route.coords).along);
        for (const h of hazards) {
          if (isRejectedOrResolved(h.status)) continue;
          const aheadMeters = h.routeAlong - along;
          // Only announce reports ahead of current route progress (avoid already passed or far off-route)
          if (aheadMeters < -10 || aheadMeters > alertFarMeters + 15) continue;

          const a = announced[h.id] || (announced[h.id] = { far: false, near: false });
          const prefix = isVerifiedReport(h)
            ? "Verified pothole ahead"
            : "Unverified pothole report ahead";

          if (enableNearAlert && aheadMeters <= alertNearMeters && !a.near) {
            if (speak(`${prefix}, within ${alertNearMeters} meters. Slow down.`)) {
              a.far = true;
              a.near = true;
              break;
            }
          } else if (aheadMeters <= alertFarMeters && !a.far) {
            if (speak(`${prefix}, in about ${alertFarMeters} meters.`)) {
              a.far = true;
              break;
            }
          }
        }
      }
    }
  }

  function start() {
    if (!destination) {
      setStatus("Select a destination first.", true);
      return;
    }
    if (!navigator.geolocation) {
      setStatus("Live GPS location is required for turn-by-turn navigation.", true);
      return;
    }

    active = true;
    announced = {};
    pendingAutoRoute = !route;
    pendingStartSpeech = !gps;
    $("gmaps-shell").classList.add("driving");
    refreshMapSize();
    syncTwinNearest();

    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }

    watchId = navigator.geolocation.watchPosition(
      updatePosition,
      () => {
        setStatus("Live location was lost or denied. Check device location settings.", true);
        stop(true);
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 }
    );

    if (route && gps) updateGuidance();
    if (!gps) {
      setStatus("Waiting for GPS lock to start turn-by-turn navigation…");
    } else if (!("speechSynthesis" in window)) {
      setStatus("Turn-by-turn navigation active (voice synthesis unavailable on this browser).");
    } else {
      speak("RoadAssist navigation started. Spoken route and pothole alerts are on.");
      setStatus("Turn-by-turn navigation active. Keep eyes on the road.");
    }
  }

  function stop(keepStatus = false) {
    active = false;
    pendingAutoRoute = false;
    pendingStartSpeech = false;
    $("gmaps-shell").classList.remove("driving");
    if (gps) setPositionMarker([gps.lat, gps.lon], gpsAccuracy);
    refreshMapSize();
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    window.speechSynthesis?.cancel();
    syncTwinNearest();
    if (!keepStatus) setStatus("Navigation exited. Route preview remains on the map.");
  }

  // Camera + YOLO11n real-time detection pipeline
  function drawCornerBrackets(ctx, x, y, w, h, len) {
    const L = Math.max(8, Math.min(len, w * 0.3, h * 0.3));
    ctx.beginPath();
    // Top-left
    ctx.moveTo(x, y + L); ctx.lineTo(x, y); ctx.lineTo(x + L, y);
    // Top-right
    ctx.moveTo(x + w - L, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + L);
    // Bottom-right
    ctx.moveTo(x + w, y + h - L); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - L, y + h);
    // Bottom-left
    ctx.moveTo(x + L, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - L);
    ctx.stroke();
  }

  function paintCameraBoxes(boxes, customW, customH) {
    const w = customW || cameraVideo.videoWidth;
    const h = customH || cameraVideo.videoHeight;
    if (!w || !h) return;
    if (cameraOverlay.width !== w) cameraOverlay.width = w;
    if (cameraOverlay.height !== h) cameraOverlay.height = h;
    const ctx = cameraOverlay.getContext("2d");
    ctx.clearRect(0, 0, w, h);

    const baseDim = Math.max(w, h);
    const fontSize = Math.max(18, Math.round(baseDim / 26));
    ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
    const lw = Math.max(3, Math.round(baseDim / 220));
    const bracketLw = Math.max(5, Math.round(baseDim / 130));
    const bracketLen = Math.round(Math.min(w, h) * 0.06);

    for (const b of boxes) {
      const isManhole = b.classId === 1;
      const stroke = isManhole ? "#f59e0b" : "#22c55e";
      const fillTint = isManhole ? "rgba(245, 158, 11, 0.14)" : "rgba(34, 197, 94, 0.14)";
      const badgeBg = isManhole ? "rgba(217, 119, 6, 0.95)" : "rgba(22, 163, 74, 0.95)";
      const textColor = isManhole ? "#1f1300" : "#04220f";
      const label = b.label || "Pothole";

      ctx.fillStyle = fillTint;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.lineWidth = bracketLw;
      drawCornerBrackets(ctx, b.x, b.y, b.w, b.h, bracketLen);

      const line1 = `${label} ${Math.round(b.confidence * 100)}% · ${b.distanceM} m`;
      const textW = ctx.measureText(line1).width;
      const padX = Math.round(fontSize * 0.45);
      const boxH = Math.round(fontSize * 1.45);
      const boxW = Math.min(w - 4, textW + padX * 2);
      const left = Math.max(2, Math.min(w - boxW - 2, b.x));
      const top = b.y >= boxH + 6 ? b.y - boxH - 4 : Math.min(h - boxH - 4, b.y + 4);

      ctx.fillStyle = badgeBg;
      ctx.fillRect(left, top, boxW, boxH);
      ctx.fillStyle = textColor;
      ctx.fillText(line1, left + padX, top + fontSize + Math.round(fontSize * 0.08));
    }

    const telem = $("camera-telemetry");
    if (boxes.length) {
      const potholes = boxes.filter((b) => b.classId !== 1);
      const pool = potholes.length ? potholes : boxes;
      const nearest = pool.reduce((a, b) => (a.distanceM < b.distanceM ? a : b));
      const kind = nearest.label || "Pothole";
      telem.textContent = `${kind}: ${nearest.distanceM} m ahead · H ${nearest.heightCm} cm · W ${nearest.widthCm} cm · Depth ~${nearest.depthCm} cm`;
      telem.hidden = false;
    } else {
      telem.hidden = true;
    }
  }

  function clearCameraOverlay() {
    lastDetections = [];
    window.RoadAssistVision?.resetTracking?.();
    const ctx = cameraOverlay.getContext("2d");
    ctx?.clearRect(0, 0, cameraOverlay.width, cameraOverlay.height);
    $("camera-telemetry").hidden = true;
    $("camera-telemetry").textContent = "";
    syncTwinNearest();
  }

  function openCameraDock() {
    if (window.innerWidth <= 900) closeDrawer();
    $("camera-dock").hidden = false;
    $("gmaps-shell").classList.add("camera-open");
  }

  function getCurrentRouteLabel() {
    const startText =
      customOrigin?.shortName ||
      $("origin-input")?.value?.trim() ||
      (gps ? "Current GPS" : "");
    const endText = destination?.shortName || $("dest-input")?.value?.trim() || "";
    if (startText && endText) return `${startText} → ${endText}`;
    if (endText) return `To ${endText}`;
    return "";
  }

  function resolveCameraPotholeCoords(det) {
    if (!gps) return null;
    const distAhead = Math.min(25, Math.max(0, Number(det?.distanceM) || 0));
    let headingDeg = Number.isFinite(gpsHeading) ? gpsHeading : null;
    let routeProj = null;

    if (route?.coords?.length) {
      routeProj = projectToRoute(gps, route.coords);
      if (headingDeg === null && Number.isFinite(routeProj.bearing)) {
        headingDeg = routeProj.bearing;
      }
    }

    const coord =
      headingDeg !== null && distAhead > 0
        ? destinationPoint(gps.lat, gps.lon, headingDeg, distAhead)
        : { lat: gps.lat, lon: gps.lon };

    if (route?.coords?.length) {
      const pProj = projectToRoute(coord, route.coords);
      return {
        ...coord,
        onRoute: pProj.distance <= 150,
        routeGap: pProj.distance,
        routeAlong: pProj.along,
      };
    }
    return { ...coord, onRoute: false, routeGap: Infinity, routeAlong: 0 };
  }

  function isDuplicateNearbyPothole(coord, minMeters = 20) {
    for (const h of allIncidents) {
      if (isRejectedOrResolved(h.status)) continue;
      if (distance(coord, { lat: Number(h.latitude), lon: Number(h.longitude) }) < minMeters) {
        return true;
      }
    }
    for (const saved of autoSavedCoords) {
      if (distance(coord, saved) < minMeters) return true;
    }
    return false;
  }

  async function maybeAutoSaveCameraPothole(potholes, mySession) {
    if (!autoSaveEnabled || autoSaveInFlight || !cameraStream) return;
    if (Date.now() - lastAutoSaveAt < 8000) return;

    const top = potholes
      .filter((b) => b.classId !== 1 && b.confidence >= 0.35 && (b.hits || 1) >= 2)
      .sort((a, b) => b.confidence - a.confidence)[0];
    if (!top) return;

    if (!gps) {
      $("camera-note").textContent = "Pothole seen — enable GPS to auto-save it to this route in DB.";
      return;
    }

    const loc = resolveCameraPotholeCoords(top);
    if (!loc || isDuplicateNearbyPothole(loc, 20)) return;

    const snapshot =
      cameraVideo.readyState >= 2 ? compressCanvasToDataUrl(cameraVideo, 640, 0.72) : null;
    const routeLabel = getCurrentRouteLabel();
    const notes = [
      routeLabel ? `Auto-captured on route: ${routeLabel}` : "Auto-captured by Car Camera",
      `YOLO ${Math.round(top.confidence * 100)}%`,
      `Dist ${top.distanceM}m · H ${top.heightCm}cm · W ${top.widthCm}cm · Depth ~${top.depthCm}cm`,
    ].join(" · ");

    autoSaveInFlight = true;
    lastAutoSaveAt = Date.now();
    try {
      const res = await fetchWithTimeout(
        "/api/incidents",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            confirmed: true,
            latitude: Number(loc.lat.toFixed(6)),
            longitude: Number(loc.lon.toFixed(6)),
            label: routeLabel ? `Pothole · ${routeLabel}` : "Pothole",
            size_label: top.size || "Medium",
            source: "camera-confirmed",
            confidence: Number(Math.min(1, Math.max(0, top.confidence)).toFixed(3)),
            location_accuracy:
              Number.isFinite(gpsAccuracy) && gpsAccuracy > 0 ? Math.round(gpsAccuracy) : null,
            notes,
            photo: snapshot,
          }),
        },
        15000
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.incident) throw new Error(data.error || "Auto-save failed");
      if (mySession !== cameraSessionId) return;

      const saved = data.incident;
      autoSavedCoords.push({ lat: Number(saved.latitude), lon: Number(saved.longitude) });
      autoSavedAtById.set(String(saved.id), Date.now());
      autoSavedCount++;
      allIncidents.unshift(saved);

      if (route?.coords?.length) {
        const proj = projectToRoute(
          { lat: Number(saved.latitude), lon: Number(saved.longitude) },
          route.coords
        );
        if (proj.distance <= 150) {
          hazards.push({ ...saved, routeGap: proj.distance, routeAlong: proj.along });
          $("route-meta").textContent = `${fmtDuration(route.duration)} (${fmt(route.distance)}) · Arrive ~${fmtArrival(route.duration)} · ${hazards.length} pothole(s) within 150 m`;
        }
      }

      const activeCount = allIncidents.filter((h) => !isRejectedOrResolved(h.status)).length;
      setDbBadge(`Neon DB · ${activeCount}`, "live");
      $("globe-pin-count").textContent = `${activeCount} active Neon incident(s)`;
      const countBadge = $("camera-autosave-count");
      if (countBadge) countBadge.textContent = `${autoSavedCount} saved`;
      drawHazards();
      renderDatabaseGrid();
      $("camera-note").textContent = `Auto-saved to DB at ${Number(saved.latitude).toFixed(5)}, ${Number(saved.longitude).toFixed(5)} (150 m alert active).`;
      $("camera-note").classList.remove("error");
      setStatus(`Auto-saved pothole to route DB (${autoSavedCount} this session).`);
    } catch (err) {
      if (mySession === cameraSessionId) {
        $("camera-note").textContent = `Auto-save pending: ${err.message}`;
      }
    } finally {
      autoSaveInFlight = false;
    }
  }

  async function maybeAutoResolveClearedPotholes(potholes, mySession) {
    if (!autoCleanEnabled || autoResolveInFlight || !cameraStream || !gps) return;
    if (Number.isFinite(gpsAccuracy) && gpsAccuracy > 40) return;

    // If any pothole is currently detected on road ahead, reset clear-pass counters for nearby incidents
    if (potholes.length > 0) {
      for (const h of allIncidents) {
        if (clearPassFrames.has(String(h.id))) {
          clearPassFrames.set(String(h.id), 0);
        }
      }
      return;
    }

    const now = Date.now();
    for (const h of allIncidents) {
      if (!h || h.is_sample || isRejectedOrResolved(h.status)) continue;
      const id = String(h.id);
      const savedAt = autoSavedAtById.get(id) || 0;
      if (now - savedAt < 45000) continue; // Don't immediately clear what was just captured

      const gap = distance(gps, { lat: Number(h.latitude), lon: Number(h.longitude) });
      if (gap > 25) {
        if (clearPassFrames.has(id)) clearPassFrames.delete(id);
        continue;
      }

      const nextCount = (clearPassFrames.get(id) || 0) + 1;
      clearPassFrames.set(id, nextCount);
      if (nextCount < 8) continue;

      autoResolveInFlight = true;
      try {
        const res = await fetchWithTimeout(
          "/api/incidents",
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id,
              action: "auto_resolve",
              source: "camera-clear",
              clear_frames: nextCount,
              latitude: gps.lat,
              longitude: gps.lon,
              gps_accuracy: Number.isFinite(gpsAccuracy) && gpsAccuracy > 0 ? Math.round(gpsAccuracy) : null,
            }),
          },
          12000
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Auto-remove failed");
        if (mySession !== cameraSessionId) return;

        clearPassFrames.delete(id);
        autoRemovedCount++;
        if (dbFilter === "all" && data?.incident) {
          allIncidents = allIncidents.map((x) => (String(x.id) === id ? data.incident : x));
        } else {
          allIncidents = allIncidents.filter((x) => String(x.id) !== id);
        }
        hazards = hazards.filter((x) => String(x.id) !== id);

        if (route) {
          $("route-meta").textContent = `${fmtDuration(route.duration)} (${fmt(route.distance)}) · Arrive ~${fmtArrival(route.duration)} · ${hazards.length} pothole(s) within 150 m`;
        }
        const activeCount = allIncidents.filter((x) => !isRejectedOrResolved(x.status)).length;
        setDbBadge(`Neon DB · ${activeCount}`, "live");
        $("globe-pin-count").textContent = `${activeCount} active Neon incident(s)`;
        const cleanBadge = $("camera-autoclean-count");
        if (cleanBadge) cleanBadge.textContent = `${autoRemovedCount} cleared`;
        drawHazards();
        renderDatabaseGrid();
        $("camera-note").textContent = "Repaired pothole verified clear — removed from active route DB.";
        $("camera-note").classList.remove("error");
        setStatus("Previous pothole looks repaired — removed from active route DB.");
        speak("Previous pothole looks repaired and has been cleared from the map.");
        break;
      } catch (err) {
        console.warn("Auto-resolve deferred:", err?.message || err);
        clearPassFrames.set(id, 4);
      } finally {
        autoResolveInFlight = false;
      }
    }
  }

  function scheduleNextScan(mySession, delayMs = 30) {
    if (cameraTimer) {
      clearTimeout(cameraTimer);
      cameraTimer = null;
    }
    if (mySession !== cameraSessionId || !cameraStream) return;
    cameraTimer = setTimeout(scanCameraFrame, delayMs);
  }

  async function scanCameraFrame() {
    const mySession = cameraSessionId;
    if (!cameraStream) return;
    if (cameraBusy || cameraVideo.readyState < 2 || !cameraVideo.videoWidth) {
      scheduleNextScan(mySession, 80);
      return;
    }
    cameraBusy = true;
    let nextDelay = 30;
    try {
      const boxes = await window.RoadAssistVision.detect(cameraVideo, undefined, { smooth: true });
      if (mySession !== cameraSessionId || !cameraStream) return;
      lastDetections = boxes;
      paintCameraBoxes(boxes);
      syncTwinNearest();

      const ms = boxes.inferenceMs || 0;
      const msTag = ms ? ` · ${ms} ms` : "";
      const potholes = boxes.filter((b) => b.classId !== 1);
      if (potholes.length) {
        $("camera-status").textContent = `${potholes.length} pothole${potholes.length === 1 ? "" : "s"}${msTag}`;
        const strong = potholes.find((p) => p.confidence >= 0.4 && (p.hits || 1) >= 2 && p.distanceM <= 20);
        if (strong && Date.now() - lastCameraVoiceAt > 8000) {
          if (speak(`Pothole ahead on camera, about ${Math.round(strong.distanceM)} meters.`)) {
            lastCameraVoiceAt = Date.now();
          }
        }
        maybeAutoSaveCameraPothole(potholes, mySession);
        maybeAutoResolveClearedPotholes(potholes, mySession);
      } else if (boxes.length) {
        $("camera-status").textContent = `${boxes.length} manhole${boxes.length === 1 ? "" : "s"}${msTag}`;
        maybeAutoResolveClearedPotholes([], mySession);
      } else {
        $("camera-status").textContent = `Scanning${msTag}`;
        maybeAutoResolveClearedPotholes([], mySession);
      }
      $("camera-note").classList.remove("error");
      $("camera-capture").hidden = false;
      nextDelay = ms > 250 ? 60 : 25;
    } catch (error) {
      if (mySession !== cameraSessionId || !cameraStream) return;
      $("camera-status").textContent = "Detection paused";
      paintCameraBoxes([]);
      $("camera-note").textContent = "Camera detection error: " + error.message;
      $("camera-note").classList.add("error");
      $("camera-retry").hidden = false;
      return;
    } finally {
      cameraBusy = false;
    }
    scheduleNextScan(mySession, nextDelay);
  }

  async function runSampleScan() {
    cameraSessionId++;
    const mySession = cameraSessionId;
    if (cameraTimer) {
      clearTimeout(cameraTimer);
      cameraTimer = null;
    }
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      cameraStream = null;
      cameraVideo.srcObject = null;
    }
    $("camera-toggle").setAttribute("aria-pressed", "false");
    clearCameraOverlay();

    const sampleImg = $("camera-sample-img");
    openCameraDock();
    $("camera-retry").hidden = true;
    $("camera-note").classList.remove("error");
    $("camera-status").textContent = "Loading sample frame…";

    try {
      if (!sampleImg.complete || !sampleImg.naturalWidth || !sampleImg.getAttribute("src")) {
        await new Promise((resolve, reject) => {
          sampleImg.onload = resolve;
          sampleImg.onerror = () => reject(new Error("Could not load sample road image."));
          sampleImg.src = "/roadassist/assets/pothole_reference.jpg";
        });
      }
      if (mySession !== cameraSessionId) return;
      sampleImg.hidden = false;
      const boxes = await window.RoadAssistVision.detect(sampleImg, (msg) => {
        if (mySession === cameraSessionId) $("camera-status").textContent = msg;
      }, { smooth: false });
      if (mySession !== cameraSessionId) return;
      lastDetections = boxes;
      paintCameraBoxes(boxes, sampleImg.naturalWidth, sampleImg.naturalHeight);
      syncTwinNearest();
      const ms = boxes.inferenceMs ? ` · ${boxes.inferenceMs} ms` : "";
      const potholes = boxes.filter((b) => b.classId !== 1);
      const engine = boxes.mode === "opencv" ? "OpenCV" : "YOLO11n";
      $("camera-status").textContent = potholes.length
        ? `${potholes.length} pothole${potholes.length === 1 ? "" : "s"} (sample${ms})`
        : `No pothole found (sample${ms})`;
      $("camera-note").textContent = potholes.length
        ? `${engine} detected pothole with Distance, Height, and Depth estimate.`
        : `${engine} ran cleanly on sample frame.`;
      $("camera-capture").hidden = false;
    } catch (error) {
      if (mySession !== cameraSessionId) return;
      $("camera-status").textContent = "Detector error";
      $("camera-note").textContent = error.message;
      $("camera-note").classList.add("error");
      $("camera-retry").hidden = false;
    }
  }

  async function startDetection(prewarmPromise = null) {
    const mySession = cameraSessionId;
    const retry = $("camera-retry");
    if (cameraTimer) {
      clearTimeout(cameraTimer);
      cameraTimer = null;
    }
    retry.hidden = true;
    $("camera-sample-img").hidden = true;
    $("camera-status").textContent = "Loading fast detector…";
    $("camera-note").textContent =
      "Starting on-device YOLO11n detector. Camera frames stay on this device.";

    try {
      const initResult = await (prewarmPromise || window.RoadAssistVision.initialize((message) => {
        if (mySession === cameraSessionId) $("camera-status").textContent = message;
      }));
      if (mySession !== cameraSessionId || !cameraStream) return;
      $("camera-note").textContent =
        initResult?.mode === "opencv"
          ? "OpenCV fallback active. Tap Capture & Report to save a sighting."
          : "YOLO11n ready. Tap Capture & Report anytime to save a sighting.";
      $("camera-note").classList.remove("error");
      $("camera-capture").hidden = false;
      scanCameraFrame();
    } catch (error) {
      if (mySession !== cameraSessionId) return;
      $("camera-status").textContent = "Camera preview · detector unavailable";
      $("camera-note").textContent = `${error.message} Keep the page open and retry when online.`;
      $("camera-note").classList.add("error");
      retry.hidden = false;
    }
  }

  async function startCamera() {
    if (cameraStream) {
      stopCamera();
      return;
    }
    cameraSessionId++;
    const mySession = cameraSessionId;
    $("camera-sample-img").hidden = true;
    clearCameraOverlay();

    if (!navigator.mediaDevices?.getUserMedia) {
      openCameraDock();
      $("camera-status").textContent = "Camera unavailable";
      $("camera-note").textContent = "Live rear camera requires HTTPS and device support. Tap Test Sample below to verify YOLO detection.";
      $("camera-note").classList.add("error");
      return;
    }

    const button = $("camera-toggle");
    button.disabled = true;
    openCameraDock();
    $("camera-retry").hidden = true;
    $("camera-status").textContent = "Starting camera & detector…";
    $("camera-note").textContent = "Allow camera access to start real-time pothole detection.";
    $("camera-note").classList.remove("error");

    // Pre-initialize YOLO11n in parallel with camera permission prompt!
    const prewarmPromise = window.RoadAssistVision?.initialize?.((msg) => {
      if (mySession === cameraSessionId && cameraStream) $("camera-status").textContent = msg;
    }).catch(() => null);

    try {
      let timeoutId;
      const streamPromise = navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      const stream = await Promise.race([
        streamPromise,
        new Promise((_, reject) => {
          timeoutId = setTimeout(() => {
            reject(new Error("Camera permission request timed out."));
          }, 12000);
        }),
      ]).finally(() => clearTimeout(timeoutId));

      if (mySession !== cameraSessionId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      cameraStream = stream;
      cameraVideo.srcObject = cameraStream;
      await cameraVideo.play();
      button.setAttribute("aria-pressed", "true");
      await startDetection(prewarmPromise);
    } catch (error) {
      stopCamera(true);
      openCameraDock();
      $("camera-status").textContent = "Camera unavailable";
      $("camera-note").textContent = `${error.message} Tap Test Sample below to test YOLO detection.`;
      $("camera-note").classList.add("error");
    } finally {
      button.disabled = false;
    }
  }

  function stopCamera(keepDock = false) {
    cameraSessionId++;
    if (cameraTimer) {
      clearTimeout(cameraTimer);
      cameraTimer = null;
    }
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      cameraStream = null;
    }
    cameraVideo.srcObject = null;
    $("camera-sample-img").hidden = true;
    clearCameraOverlay();
    if (!keepDock) {
      $("camera-dock").hidden = true;
      $("gmaps-shell").classList.remove("camera-open");
    }
    $("camera-capture").hidden = true;
    $("camera-toggle").setAttribute("aria-pressed", "false");
    $("camera-status").textContent = "Camera off";
    $("camera-note").classList.remove("error");
  }

  // Report Modal Logic
  function setReportPhoto(dataUrl) {
    pendingReportPhoto = dataUrl || null;
    if (pendingReportPhoto) {
      $("report-photo-img").src = pendingReportPhoto;
      $("report-photo-preview").hidden = false;
    } else {
      $("report-photo-img").removeAttribute("src");
      $("report-photo-preview").hidden = true;
      $("report-photo-file").value = "";
    }
  }

  function captureReportGps() {
    if (!navigator.geolocation) {
      $("report-accuracy").value = "GPS unavailable on this device";
      return;
    }
    $("report-accuracy").value = "Reading GPS accuracy…";
    navigator.geolocation.getCurrentPosition(
      (p) => {
        updatePosition(p);
        reportGpsAccuracy = Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null;
        $("report-lat").value = p.coords.latitude.toFixed(6);
        $("report-lon").value = p.coords.longitude.toFixed(6);
        $("report-accuracy").value = reportGpsAccuracy
          ? `±${reportGpsAccuracy} m (GPS locked)`
          : "GPS locked";
        $("report-error").hidden = true;
      },
      () => {
        $("report-accuracy").value = "GPS permission denied or unavailable";
        $("report-error").textContent = "Could not lock GPS. You can enter coordinates or use map center.";
        $("report-error").hidden = false;
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  }

  function openReportModal(prefill = {}) {
    $("report-error").hidden = true;
    $("report-confirm").checked = false;

    const center = map?.getCenter();
    const pLat = prefill.latitude ?? prefill.lat;
    const pLon = prefill.longitude ?? prefill.lon;
    const hasExplicitCoords = Number.isFinite(pLat) && Number.isFinite(pLon);
    const lat = hasExplicitCoords ? pLat : gps?.lat ?? center?.lat;
    const lon = hasExplicitCoords ? pLon : gps?.lon ?? center?.lng;
    reportGpsAccuracy = !hasExplicitCoords && gps && Number.isFinite(gpsAccuracy) ? Math.round(gpsAccuracy) : null;

    $("report-lat").value = Number.isFinite(lat) ? Number(lat).toFixed(6) : "";
    $("report-lon").value = Number.isFinite(lon) ? Number(lon).toFixed(6) : "";
    $("report-accuracy").value = reportGpsAccuracy
      ? `±${reportGpsAccuracy} m (GPS locked)`
      : hasExplicitCoords
      ? "Manual / map pin (no GPS accuracy)"
      : "Tap 'Get my GPS' to record GPS accuracy";
    $("report-label").value = prefill.label || "Pothole";
    $("report-size").value = prefill.size_label || "Medium";
    $("report-source").value = prefill.source || "user-report";
    $("report-confidence").value =
      prefill.confidence !== undefined ? Number(prefill.confidence).toFixed(2) : "1.00";
    $("report-notes").value = prefill.notes || "";
    setReportPhoto(prefill.photo || null);

    $("report-modal").hidden = false;
    $("report-lat").focus();

    // Read GPS only after user explicitly chooses to report (if no coords/GPS yet)
    if (!hasExplicitCoords && !gps) {
      captureReportGps();
    }
  }

  function closeReportModal() {
    $("report-modal").hidden = true;
  }

  $("camera-capture").onclick = () => {
    const top = lastDetections.find((b) => b.classId !== 1) || lastDetections[0];
    const sampleImg = $("camera-sample-img");
    const mediaSource =
      !sampleImg.hidden && sampleImg.naturalWidth
        ? sampleImg
        : cameraVideo.readyState >= 2
        ? cameraVideo
        : null;
    const snapshot = mediaSource ? compressCanvasToDataUrl(mediaSource, 720, 0.78) : null;
    openReportModal({
      latitude: gps?.lat,
      longitude: gps?.lon,
      source: top ? "camera-confirmed" : "user-report",
      confidence: top ? top.confidence : 1.0,
      size_label: top ? top.size : "Medium",
      notes: top
        ? `YOLO detection (${Math.round(top.confidence * 100)}%, Dist ${top.distanceM}m, H ${top.heightCm}cm, Depth ~${top.depthCm}cm)`
        : "",
      photo: snapshot,
    });
  };

  $("report-use-gps").onclick = captureReportGps;

  $("report-use-map").onclick = () => {
    const c = map?.getCenter();
    if (!c) return;
    reportGpsAccuracy = null;
    $("report-lat").value = c.lat.toFixed(6);
    $("report-lon").value = c.lng.toFixed(6);
    $("report-accuracy").value = "Map center selected (no GPS accuracy)";
    $("report-error").hidden = true;
  };

  $("report-photo-file").onchange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    $("report-error").hidden = true;
    const reader = new FileReader();
    reader.onerror = () => {
      $("report-error").textContent = "Could not read the selected image file.";
      $("report-error").hidden = false;
    };
    reader.onload = () => {
      const img = new Image();
      img.onload = () => setReportPhoto(compressCanvasToDataUrl(img, 720, 0.78));
      img.onerror = () => {
        $("report-error").textContent = "Unsupported or corrupted image file. Use JPEG, PNG, or WebP.";
        $("report-error").hidden = false;
        setReportPhoto(null);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  $("report-photo-clear").onclick = () => setReportPhoto(null);
  $("report-close").onclick = closeReportModal;
  $("report-cancel").onclick = closeReportModal;
  $("report-modal").onclick = (e) => {
    if (e.target === $("report-modal")) closeReportModal();
  };

  $("report-form").onsubmit = async (e) => {
    e.preventDefault();
    const errEl = $("report-error");
    errEl.hidden = true;

    const lat = Number($("report-lat").value);
    const lon = Number($("report-lon").value);
    const conf = Number($("report-confidence").value);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      errEl.textContent = "Please provide valid latitude (-90 to 90) and longitude (-180 to 180).";
      errEl.hidden = false;
      return;
    }
    if (!$("report-confirm").checked) {
      errEl.textContent = "Please confirm the checkbox before saving this pothole report.";
      errEl.hidden = false;
      return;
    }

    const submitBtn = $("report-submit");
    submitBtn.disabled = true;
    submitBtn.textContent = "Saving…";

    try {
      const res = await fetchWithTimeout(
        "/api/incidents",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            confirmed: true,
            latitude: lat,
            longitude: lon,
            label: $("report-label").value.trim() || "Pothole",
            size_label: $("report-size").value,
            source: $("report-source").value === "camera-confirmed" ? "camera-confirmed" : "user-report",
            confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 1,
            location_accuracy: reportGpsAccuracy,
            notes: $("report-notes").value.trim(),
            photo: pendingReportPhoto,
          }),
        },
        15000
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not save report.");

      closeReportModal();
      await loadHazards(dbFilter === "all");
      map?.setView([lat, lon], 16);
      setStatus("Pothole report saved and added to the map.");
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Save Pothole Report";
    }
  };

  // Wire Google-Maps Search & Directions Interactions
  $("destination").addEventListener("input", () => {
    $("search-clear").hidden = !$("destination").value.trim();
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      runAutocomplete($("destination"), $("results"), (place) => selectPlace(place));
    }, 350);
  });

  $("destination").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      clearTimeout(debounceTimer);
      runAutocomplete($("destination"), $("results"), (place) => selectPlace(place));
    }
  });

  $("search").onclick = () => {
    clearTimeout(debounceTimer);
    runAutocomplete($("destination"), $("results"), (place) => selectPlace(place));
  };

  $("search-clear").onclick = () => {
    searchAbort?.abort();
    searchSeq++;
    clearTimeout(debounceTimer);
    $("destination").value = "";
    $("search-clear").hidden = true;
    $("results").hidden = true;
    $("destination").focus();
  };

  $("origin-input").addEventListener("input", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      runAutocomplete($("origin-input"), $("origin-results"), (place) => {
        customOrigin = place;
        $("origin-input").value = place.shortName || place.name;
        if (destination) buildRoute();
      });
    }, 350);
  });

  $("dest-input").addEventListener("input", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      runAutocomplete($("dest-input"), $("dest-results"), (place) => {
        selectPlace(place, { fly: false });
        openDrawer("directions");
        buildRoute();
      });
    }, 350);
  });

  $("use-gps-origin-btn").onclick = () => {
    customOrigin = null;
    $("origin-input").value = "Your location (GPS)";
    if (!gps) locateAndRoute();
    else if (destination) buildRoute();
  };

  $("swap-waypoints-btn").onclick = () => {
    const oldOrigin = customOrigin || (gps ? { ...gps, name: "Your location (GPS)", shortName: "Your location (GPS)" } : null);
    const oldDest = destination;
    if (!oldOrigin && !oldDest) return;
    customOrigin = oldDest;
    destination = oldOrigin;
    $("origin-input").value = customOrigin ? customOrigin.shortName || customOrigin.name : "";
    $("dest-input").value = destination ? destination.shortName || destination.name : "";
    route = null;
    steps = [];
    hazards = [];
    candidateRoutes = [];
    routeLayer?.clearLayers();
    destinationMarker?.remove();
    destinationMarker = destination ? createDestinationMarker(destination.lat, destination.lon) : null;
    $("route-alternatives").innerHTML = "";
    renderSteps();
    drawHazards();
    if ((customOrigin || gps) && destination) buildRoute();
  };

  $("drawer-toggle-btn").onclick = () => {
    if ($("gm-drawer").hidden) openDrawer(route || destination ? "directions" : "place");
    else closeDrawer();
  };
  $("drawer-close-btn").onclick = closeDrawer;

  $("directions-toggle-btn").onclick = () => {
    openDrawer("directions");
    if (!customOrigin && !$("origin-input").value) {
      $("origin-input").value = gps ? "Your location (GPS)" : "";
    }
    if (destination && !$("dest-input").value) {
      $("dest-input").value = destination.shortName || destination.name;
    }
  };

  $("tab-place-btn").onclick = () => openDrawer("place");
  $("tab-directions-btn").onclick = () => openDrawer("directions");
  $("subtab-steps").onclick = () => switchSubtab("steps");
  $("subtab-hazards").onclick = () => switchSubtab("hazards");

  $("place-directions-btn").onclick = () => {
    openDrawer("directions");
    if (destination) buildRoute();
  };
  $("place-start-btn").onclick = () => {
    if (!route && destination && (gps || customOrigin)) buildRoute();
    start();
  };
  $("place-origin-btn").onclick = () => {
    if (!selectedPlace) return;
    customOrigin = selectedPlace;
    $("origin-input").value = selectedPlace.shortName || selectedPlace.name;
    openDrawer("directions");
    setStatus(`Start point set to ${selectedPlace.shortName || selectedPlace.name}`);
  };
  $("place-report-btn").onclick = () => openReportModal(selectedPlace || {});

  $("route-button").onclick = () => buildRoute();
  $("start-button").onclick = start;
  $("stop-button").onclick = () => stop(false);

  // Map right controls (Layers, Fullscreen, Recenter, Zoom)
  $("layers-btn").onclick = (e) => {
    e.stopPropagation();
    const pop = $("layers-popover");
    const next = !pop.hidden;
    pop.hidden = next;
    $("layers-btn").setAttribute("aria-expanded", String(!next));
  };

  document.querySelectorAll("[data-map-style]").forEach((btn) => {
    btn.onclick = () => setMapStyle(btn.dataset.mapStyle);
  });

  $("toggle-twin-pip").onchange = (e) => {
    $("twin-pip").hidden = !e.target.checked;
  };

  $("alert-far-select").onchange = (e) => {
    const val = Number(e.target.value);
    if (Number.isFinite(val) && val >= 50) alertFarMeters = val;
  };
  $("alert-near-toggle").onchange = (e) => {
    enableNearAlert = Boolean(e.target.checked);
  };

  $("fullscreen-btn").onclick = () => {
    const shell = $("gmaps-shell");
    const isFull = shell.classList.toggle("is-fullscreen");
    document.body.classList.toggle("map-locked", isFull);
    $("fullscreen-btn").innerHTML = isFull ? ICONS.collapse : ICONS.fullscreen;
    refreshMapSize();
  };

  $("zoom-in-btn").onclick = () => map?.zoomIn();
  $("zoom-out-btn").onclick = () => map?.zoomOut();
  $("recenter-fab").onclick = locate;
  $("hud-recenter-btn").onclick = () => {
    if (gps && map) map.setView([gps.lat, gps.lon], 17);
    else locate();
  };
  $("locate-button").onclick = locate;

  $("chip-potholes").onclick = () => {
    showAllPotholes = !showAllPotholes;
    $("chip-potholes").setAttribute("aria-pressed", String(showAllPotholes));
    drawHazards();
  };

  // Voice toggles
  function toggleVoiceSetting() {
    voice = !voice;
    syncVoiceButtons();
    if (!voice) window.speechSynthesis?.cancel();
  }
  function syncVoiceButtons() {
    $("voice-toggle").textContent = voice ? "Voice on" : "Voice off";
    $("voice-toggle").setAttribute("aria-pressed", String(voice));
    $("menu-voice-btn").textContent = voice ? "Voice alerts: On" : "Voice alerts: Off";
    $("menu-voice-btn").setAttribute("aria-pressed", String(voice));
    $("hud-voice-btn").innerHTML = voice
      ? `${ICONS.voiceOn} <span>Voice</span>`
      : `${ICONS.voiceOff} <span>Muted</span>`;
  }
  $("voice-toggle").onclick = toggleVoiceSetting;
  $("menu-voice-btn").onclick = toggleVoiceSetting;
  $("hud-voice-btn").onclick = toggleVoiceSetting;

  // Camera buttons
  $("camera-autosave-toggle").onchange = (e) => {
    autoSaveEnabled = Boolean(e.target.checked);
    $("camera-note").textContent = autoSaveEnabled
      ? "Auto-save ON: detected potholes match GPS and save to route DB."
      : "Auto-save OFF: tap Capture & Report to save manually.";
  };
  $("camera-autoclean-toggle").onchange = (e) => {
    autoCleanEnabled = Boolean(e.target.checked);
    if (!autoCleanEnabled) clearPassFrames.clear();
    $("camera-note").textContent = autoCleanEnabled
      ? "Auto-remove ON: repaired potholes clear automatically on revisit."
      : "Auto-remove OFF: existing potholes stay active until manually updated.";
  };
  $("camera-toggle").onclick = startCamera;
  $("camera-close").onclick = () => stopCamera(false);
  $("camera-sample-btn").onclick = runSampleScan;
  $("camera-retry").onclick = () => {
    if (cameraStream) startDetection();
    else if (!$("camera-sample-img").hidden) runSampleScan();
    else startCamera();
  };
  $("hero-camera-btn").onclick = () => {
    $("navigator").scrollIntoView({ behavior: "smooth" });
    if (!cameraStream) startCamera();
  };

  // Report modal openers
  $("nav-report-btn").onclick = () => openReportModal();
  $("report-open-button").onclick = () => openReportModal();
  $("db-report-btn").onclick = () => openReportModal();
  $("db-refresh-btn").onclick = () => loadHazards(dbFilter === "all");

  // DB filter chips
  document.querySelectorAll(".filter-chip[data-filter]").forEach((chip) => {
    chip.onclick = () => {
      dbFilter = chip.dataset.filter;
      document.querySelectorAll(".filter-chip[data-filter]").forEach((c) =>
        c.setAttribute("aria-pressed", String(c === chip))
      );
      if (dbFilter === "all") loadHazards(true);
      else renderDatabaseGrid();
    };
  });

  // Mobile nav menu toggle
  const menuBtn = $("nav-menu-btn");
  const navLinks = $("nav-links");
  menuBtn.onclick = () => {
    const open = navLinks.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", String(open));
  };
  navLinks.querySelectorAll("a").forEach((a) => {
    a.onclick = () => {
      navLinks.classList.remove("open");
      menuBtn.setAttribute("aria-expanded", "false");
    };
  });

  // Global dismiss handlers
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".gm-left-stack")) {
      $("results").hidden = true;
      $("origin-results").hidden = true;
      $("dest-results").hidden = true;
    }
    if (!e.target.closest(".gm-layers-wrap")) {
      $("layers-popover").hidden = true;
      $("layers-btn").setAttribute("aria-expanded", "false");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("report-modal").hidden) {
        closeReportModal();
      } else if ($("gmaps-shell").classList.contains("is-fullscreen")) {
        $("fullscreen-btn").click();
      }
    }
  });

  window.addEventListener("pagehide", () => stopCamera(false));

  loadHazards(false);
})();
