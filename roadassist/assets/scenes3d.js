import * as THREE from "/roadassist/assets/vendor/three/three.module.js";
import { GLTFLoader } from "/roadassist/assets/vendor/three/GLTFLoader.js";

const MERCEDES_GLB_URL = "/roadassist/assets/models/mercedes-gls-580.glb";
const WHEEL_NAMES = new Set(["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"]);

const REDUCED_MOTION = () =>
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function createSafeRenderer(canvas, { alpha = true, antialias = true } = {}) {
  try {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha,
      antialias,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.35;
    return renderer;
  } catch {
    return null;
  }
}

function observeVisibility(element, onChange) {
  if (!("IntersectionObserver" in window)) {
    onChange(true);
    return () => {};
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.target === element) {
          onChange(entry.isIntersecting);
        }
      }
    },
    { threshold: 0.04 }
  );
  io.observe(element);
  return () => io.disconnect();
}

let cachedGltfPromise = null;

function loadMercedesModel() {
  if (!cachedGltfPromise) {
    cachedGltfPromise = new Promise((resolve, reject) => {
      const loader = new GLTFLoader();
      loader.load(
        MERCEDES_GLB_URL,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => {
          cachedGltfPromise = null;
          reject(err);
        }
      );
    });
  }
  return cachedGltfPromise;
}

function instantiateMercedes(onReady) {
  const wrapper = new THREE.Group();
  const wheels = [];

  loadMercedesModel()
    .then((sourceScene) => {
      const clone = sourceScene.clone(true);
      clone.traverse((obj) => {
        if (WHEEL_NAMES.has(obj.name)) {
          wheels.push(obj);
        }
        if (obj.isMesh && obj.material) {
          // Tune materials for crisp dark-studio lighting
          const m = obj.material;
          if (m.name === "Polar_White") {
            m.color.setHex(0xf1f5f9);
            m.metalness = 0.38;
            m.roughness = 0.16;
          } else if (m.name === "WindowsTint") {
            m.color.setHex(0x090f1c);
            m.opacity = 0.78;
            m.transparent = true;
          } else if (m.name === "Lights_Glass") {
            m.color.setHex(0xe0f2fe);
            m.opacity = 0.38;
            m.transparent = true;
          } else if (m.name === "Color_A07" || m.name === "Color_A08") {
            m.emissive = new THREE.Color(0x991b1b);
            m.emissiveIntensity = 0.45;
          }
        }
      });

      // Subtle translucent LED headlight beams on road ahead
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.07,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      for (const bx of [-0.66, 0.66]) {
        const beam = new THREE.Mesh(new THREE.ConeGeometry(0.85, 4.0, 16, 1, true), beamMat);
        beam.rotation.x = -Math.PI / 2;
        beam.position.set(bx, 0.42, 4.15);
        clone.add(beam);
      }

      wrapper.add(clone);
      onReady?.();
    })
    .catch((err) => {
      console.error("Could not load Mercedes-Benz GLS 580 GLB model:", err);
    });

  return { group: wrapper, wheels };
}

function buildHighEndPothole(scale = 1) {
  const group = new THREE.Group();

  const apron = new THREE.Mesh(
    new THREE.RingGeometry(0.55 * scale, 0.92 * scale, 18),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.95, side: THREE.DoubleSide })
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = 0.022;

  const cavity = new THREE.Mesh(
    new THREE.CylinderGeometry(0.54 * scale, 0.32 * scale, 0.16 * scale, 18),
    new THREE.MeshStandardMaterial({
      color: 0x070a12,
      emissive: 0x991b1b,
      emissiveIntensity: 0.42,
      roughness: 0.35,
      metalness: 0.3,
    })
  );
  cavity.position.y = -0.03;

  const pulseRing = new THREE.Mesh(
    new THREE.RingGeometry(0.75 * scale, 0.9 * scale, 32),
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    })
  );
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.position.y = 0.035;

  const sonarRing = new THREE.Mesh(
    new THREE.RingGeometry(0.95 * scale, 1.04 * scale, 32),
    new THREE.MeshBasicMaterial({
      color: 0xfb7185,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
    })
  );
  sonarRing.rotation.x = -Math.PI / 2;
  sonarRing.position.y = 0.032;

  const boxH = 0.76 * scale;
  const bboxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.7 * scale, boxH, 1.7 * scale));
  const bboxMat = new THREE.LineBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.95 });
  const bbox = new THREE.LineSegments(bboxGeo, bboxMat);
  bbox.position.y = boxH / 2 + 0.04;

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.015, 0.82 * scale, 8),
    new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.65 })
  );
  stem.position.y = boxH + 0.41 * scale;

  const beacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.11 * scale, 0),
    new THREE.MeshBasicMaterial({ color: 0x34d399 })
  );
  beacon.position.y = boxH + 0.85 * scale;

  group.add(apron, cavity, pulseRing, sonarRing, bbox, stem, beacon);
  return { group, pulseRing, sonarRing, bbox, bboxMat, beacon };
}

function createAsphaltTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#0b0f17";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle worn tire track sheen
  for (const tx of [158, 354]) {
    const grad = ctx.createLinearGradient(tx - 48, 0, tx + 48, 0);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.5, "rgba(148,163,184,0.055)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(tx - 48, 0, 96, 512);
  }

  // Fine aggregate asphalt micro-grain
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 11000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 16 + Math.floor(rand() * 34);
    const a = 0.08 + rand() * 0.22;
    ctx.fillStyle = `rgba(${v},${v + 4},${v + 12},${a.toFixed(2)})`;
    ctx.fillRect(x, y, rand() > 0.7 ? 2 : 1, rand() > 0.7 ? 2 : 1);
  }

  // Crisp subtle shoulder hairlines
  ctx.fillStyle = "rgba(226,232,240,0.16)";
  ctx.fillRect(18, 0, 3, 512);
  ctx.fillRect(491, 0, 3, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 5);
  tex.anisotropy = 4;
  return tex;
}

function createContactShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(128, 256, 20, 128, 256, 128);
  g.addColorStop(0, "rgba(0,0,0,0.88)");
  g.addColorStop(0.55, "rgba(0,0,0,0.52)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.scale(1, 2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.restore();
  return new THREE.CanvasTexture(c);
}

function createRadarFanTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");
  const cx = 256;
  const cy = 492;

  const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, 460);
  grad.addColorStop(0, "rgba(16,185,129,0.28)");
  grad.addColorStop(0.45, "rgba(16,185,129,0.12)");
  grad.addColorStop(0.88, "rgba(16,185,129,0.03)");
  grad.addColorStop(1, "rgba(16,185,129,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, 460, -Math.PI * 0.72, -Math.PI * 0.28);
  ctx.closePath();
  ctx.fill();

  // Range arcs (50 m / 100 m / 150 m)
  ctx.strokeStyle = "rgba(110,231,183,0.34)";
  ctx.lineWidth = 2;
  for (const r of [150, 295, 440]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI * 0.71, -Math.PI * 0.29);
    ctx.stroke();
  }

  // Fine radial ticks
  ctx.strokeStyle = "rgba(226,232,240,0.14)";
  ctx.lineWidth = 1;
  for (let a = -0.71; a <= -0.29; a += 0.084) {
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(Math.PI * a) * 40, cy + Math.sin(Math.PI * a) * 40);
    ctx.lineTo(cx + Math.cos(Math.PI * a) * 448, cy + Math.sin(Math.PI * a) * 448);
    ctx.stroke();
  }

  return new THREE.CanvasTexture(c);
}

function createHeadlightPoolTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(128, 490, 6, 128, 220, 290);
  g.addColorStop(0, "rgba(241,245,249,0.52)");
  g.addColorStop(0.35, "rgba(224,242,254,0.18)");
  g.addColorStop(0.8, "rgba(224,242,254,0.03)");
  g.addColorStop(1, "rgba(224,242,254,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(92, 512);
  ctx.lineTo(164, 512);
  ctx.lineTo(256, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();
  return new THREE.CanvasTexture(c);
}

export function initHero3D(canvas, { onTelemetry } = {}) {
  if (!canvas) return null;
  const renderer = createSafeRenderer(canvas);
  if (!renderer) return null;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x06080d, 0.024);

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 140);
  const INTRO_START = new THREE.Vector3(-3.3, 1.05, 6.9);
  camera.position.copy(INTRO_START);

  // Studio automotive lighting rig (Mercedes-Benz dark cyclorama aesthetic)
  scene.add(new THREE.HemisphereLight(0xf1f5f9, 0x0b101b, 1.15));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.75);
  keyLight.position.set(6, 12, 7);
  const fillLight = new THREE.DirectionalLight(0xcbd5e1, 1.1);
  fillLight.position.set(-7, 5, 4);
  const rimCool = new THREE.PointLight(0xe2e8f0, 26, 30);
  rimCool.position.set(-5.2, 3.6, -2.5);
  const rimWarm = new THREE.PointLight(0xf59e0b, 12, 24);
  rimWarm.position.set(5.6, 2.0, -4.5);
  scene.add(keyLight, fillLight, rimCool, rimWarm);

  // Suspended overhead linear LED showroom softboxes
  const softboxMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
  });
  const softboxGlowMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const [sx, sz, rotY] of [
    [-2.4, 1.2, 0],
    [0, 1.2, 0],
    [2.4, 1.2, 0],
  ]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 14), softboxMat);
    bar.rotation.x = Math.PI / 2;
    bar.rotation.z = rotY;
    bar.position.set(sx, 5.4, sz);
    scene.add(bar);

    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 14.5), softboxGlowMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.set(sx, 5.38, sz);
    scene.add(halo);
  }

  // Procedural wet-asphalt studio deck with scrolling tire grain
  const asphaltTex = createAsphaltTexture();
  const roadSurface = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 60),
    new THREE.MeshStandardMaterial({
      map: asphaltTex,
      color: 0x64748b,
      roughness: 0.42,
      metalness: 0.42,
    })
  );
  roadSurface.rotation.x = -Math.PI / 2;
  scene.add(roadSurface);

  // Subtle architectural shoulder rails
  const railGeo = new THREE.BoxGeometry(0.06, 0.04, 58);
  const leftRail = new THREE.Mesh(railGeo, new THREE.MeshBasicMaterial({ color: 0x334155 }));
  leftRail.position.set(-2.9, 0.02, 2);
  const rightRail = new THREE.Mesh(railGeo, new THREE.MeshBasicMaterial({ color: 0x334155 }));
  rightRail.position.set(2.9, 0.02, 2);
  scene.add(leftRail, rightRail);

  // Precision dashed center lane markers
  const dashes = [];
  const dashGeo = new THREE.PlaneGeometry(0.11, 1.65);
  dashGeo.rotateX(-Math.PI / 2);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.72 });
  for (let i = 0; i < 14; i++) {
    const dash = new THREE.Mesh(dashGeo, dashMat);
    dash.position.set(0, 0.018, -16 + i * 3.5);
    scene.add(dash);
    dashes.push(dash);
  }

  // Exact same Mercedes-Benz GLS 580 GLB model
  const car = instantiateMercedes(() => {
    if (reduced && visible) renderer.render(scene, camera);
  });
  car.group.position.set(-0.22, 0, -1.25);
  scene.add(car.group);

  // Soft contact shadow directly underneath the GLS 580
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.15, 6.2),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.014, 0.15);
  car.group.add(shadowPlane);

  // Ground-projected digital headlight pool ahead of the GLS 580
  const lightPool = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 12.5),
    new THREE.MeshBasicMaterial({
      map: createHeadlightPoolTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.8,
    })
  );
  lightPool.rotation.x = -Math.PI / 2;
  lightPool.position.set(0, 0.02, 7.6);
  car.group.add(lightPool);

  // Semicircular 150 m LiDAR scan fan projected from the front bumper
  const radarFan = new THREE.Mesh(
    new THREE.PlaneGeometry(11.6, 11.6),
    new THREE.MeshBasicMaterial({
      map: createRadarFanTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.92,
    })
  );
  radarFan.rotation.x = -Math.PI / 2;
  radarFan.position.set(0, 0.028, 6.9);
  car.group.add(radarFan);

  // Sweeping precision laser scanline gliding across the road surface
  const laserSweep = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 0.05),
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      blending: THREE.AdditiveBlending,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  laserSweep.rotation.x = -Math.PI / 2;
  laserSweep.position.set(0, 0.036, 3.5);
  scene.add(laserSweep);

  // Subtle high-speed airflow telemetry streaks passing the vehicle
  const streakCount = 46;
  const streakPositions = new Float32Array(streakCount * 6);
  const streakSpeeds = new Float32Array(streakCount);
  for (let i = 0; i < streakCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (2.6 + Math.random() * 5.2);
    const y = 0.25 + Math.random() * 3.6;
    const z = -12 + Math.random() * 34;
    const len = 0.9 + Math.random() * 1.4;
    streakSpeeds[i] = 0.28 + Math.random() * 0.24;
    streakPositions[i * 6] = x;
    streakPositions[i * 6 + 1] = y;
    streakPositions[i * 6 + 2] = z;
    streakPositions[i * 6 + 3] = x;
    streakPositions[i * 6 + 4] = y;
    streakPositions[i * 6 + 5] = z + len;
  }
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute("position", new THREE.BufferAttribute(streakPositions, 3));
  const streaks = new THREE.LineSegments(
    streakGeo,
    new THREE.LineBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.24,
    })
  );
  scene.add(streaks);

  // Scanned 3D road pothole with precision lock-on wireframe
  const pothole = buildHighEndPothole(0.95);
  pothole.group.position.set(0.82, 0.01, 5.2);
  scene.add(pothole.group);

  // Interactive camera presets
  const VIEWS = {
    showroom: { pos: new THREE.Vector3(4.55, 2.28, 7.25), look: new THREE.Vector3(0.05, 0.72, 1.35) },
    chase: { pos: new THREE.Vector3(-0.22, 3.25, -9.2), look: new THREE.Vector3(0.0, 0.35, 5.0) },
    low: { pos: new THREE.Vector3(3.15, 0.96, 5.25), look: new THREE.Vector3(-0.1, 0.58, 0.55) },
  };
  let activeView = "showroom";
  const desiredPos = VIEWS.showroom.pos.clone();
  const currentLook = VIEWS.showroom.look.clone();

  let pointerX = 0;
  let pointerY = 0;
  const onPointer = (e) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
  };
  const onPointerLeave = () => {
    pointerX = 0;
    pointerY = 0;
  };
  canvas.addEventListener("pointermove", onPointer, { passive: true });
  canvas.addEventListener("pointerleave", onPointerLeave, { passive: true });

  function resize() {
    const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 900;
    const h = canvas.clientHeight || canvas.parentElement?.clientHeight || 480;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  const ro = "ResizeObserver" in window ? new ResizeObserver(resize) : null;
  ro?.observe(canvas);

  let raf = null;
  let visible = true;
  let t = 0;
  let lastTelemAt = 0;
  let potholeSide = 1;
  const reduced = REDUCED_MOTION();

  function frame() {
    if (!visible) {
      raf = null;
      return;
    }
    t += 0.016;

    if (!reduced) {
      // Smooth asphalt & lane scrolling
      asphaltTex.offset.y += 0.019;
      for (const dash of dashes) {
        dash.position.z -= 0.21;
        if (dash.position.z < -16) dash.position.z += 49;
      }

      // Spin all 4 GLS 580 wheels + realistic micro suspension heave
      for (const w of car.wheels) w.rotation.x += 0.26;
      car.group.position.y = Math.sin(t * 2.8) * 0.01;
      car.group.rotation.z = Math.sin(t * 1.1) * 0.004;

      // Subtle airflow streaks
      const posAttr = streakGeo.attributes.position;
      for (let i = 0; i < streakCount; i++) {
        const sp = streakSpeeds[i];
        const i6 = i * 6;
        streakPositions[i6 + 2] -= sp;
        streakPositions[i6 + 5] -= sp;
        if (streakPositions[i6 + 5] < -14) {
          const reset = 22 + Math.random() * 10;
          const len = streakPositions[i6 + 5] - streakPositions[i6 + 2];
          streakPositions[i6 + 2] = reset;
          streakPositions[i6 + 5] = reset + len;
        }
      }
      posAttr.needsUpdate = true;

      // Forward radar sweep & subtle lane-avoidance glide around detected pothole
      const sweepProg = (t * 0.72) % 1;
      laserSweep.position.z = 1.6 + sweepProg * 9.8;
      laserSweep.material.opacity = Math.sin(sweepProg * Math.PI) * 0.85;

      pothole.group.position.z -= 0.115;
      if (pothole.group.position.z < -5.2) {
        pothole.group.position.z = 15.6;
        potholeSide = potholeSide > 0 ? -1 : 1;
        pothole.group.position.x = potholeSide > 0 ? 0.88 : -0.82;
      }

      const relZ = pothole.group.position.z - car.group.position.z;
      const inRange = relZ > 1.0 && relZ < 11.8;
      const avoidTargetX = inRange && relZ < 6.8 ? -potholeSide * 0.36 : -0.1;
      car.group.position.x += (avoidTargetX - car.group.position.x) * 0.04;
      car.group.rotation.y += ((avoidTargetX - car.group.position.x) * 0.16 - car.group.rotation.y) * 0.08;

      pothole.bbox.visible = inRange;
      pothole.beacon.visible = inRange;
      pothole.bboxMat.opacity = inRange ? 0.72 + 0.28 * Math.sin(t * 9) : 0;
      pothole.bboxMat.color.setHex(relZ < 5.0 ? 0xf59e0b : 0x34d399);
      pothole.pulseRing.scale.setScalar(1 + 0.14 * Math.sin(t * 6));
      const sProg = (t * 1.35) % 1;
      pothole.sonarRing.scale.setScalar(0.85 + sProg * 0.82);
      pothole.sonarRing.material.opacity = (1 - sProg) * 0.72;
      pothole.beacon.rotation.y += 0.06;

      // Stream live distance telemetry back to hero HUD strip (~10 Hz)
      if (onTelemetry && performance.now() - lastTelemAt > 95) {
        lastTelemAt = performance.now();
        const distM = inRange ? Math.max(4, Math.round((relZ / 11.8) * 148)) : null;
        onTelemetry({
          distanceM: distM,
          status: !inRange ? "CLEAR" : relZ < 5.0 ? "CRITICAL" : "LOCKED",
          lane: potholeSide > 0 ? "RIGHT" : "LEFT",
        });
      }

      // Dramatic 2.4s cubic ease-out opening crane-in camera move
      const introProgress = Math.min(1, t / 2.4);
      const ease = 1 - Math.pow(1 - introProgress, 3);
      const v = VIEWS[activeView] || VIEWS.showroom;
      desiredPos.copy(v.pos);
      desiredPos.x += pointerX * 1.15 + Math.sin(t * 0.35) * 0.22;
      desiredPos.y += -pointerY * 0.45 + Math.cos(t * 0.28) * 0.08;
      if (introProgress < 1) {
        camera.position.lerpVectors(INTRO_START, desiredPos, ease);
      } else {
        camera.position.lerp(desiredPos, 0.055);
      }
      currentLook.lerp(v.look, 0.065);
      camera.lookAt(currentLook);
    } else {
      const v = VIEWS[activeView] || VIEWS.showroom;
      camera.position.copy(v.pos);
      camera.lookAt(v.look);
    }

    renderer.render(scene, camera);
    if (!reduced) raf = requestAnimationFrame(frame);
  }

  const unobserve = observeVisibility(canvas, (isVis) => {
    visible = isVis;
    if (visible && !raf) frame();
  });
  frame();

  return {
    setView(viewName) {
      if (!VIEWS[viewName]) return;
      activeView = viewName;
      if (reduced && visible) frame();
    },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      unobserve();
      ro?.disconnect();
      canvas.removeEventListener("pointermove", onPointer);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      renderer.dispose();
    },
  };
}

export function initCarPothole3D(canvas) {
  if (!canvas) return null;
  const renderer = createSafeRenderer(canvas);
  if (!renderer) return null;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x090e1e, 0.028);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 80);
  camera.position.set(5.9, 3.6, 6.7);

  scene.add(new THREE.AmbientLight(0xf8fafc, 1.45));
  const sun = new THREE.DirectionalLight(0xffffff, 2.65);
  sun.position.set(6, 11, 5);
  const fill = new THREE.DirectionalLight(0xdbeafe, 1.3);
  fill.position.set(-6, 5, 4);
  const rimBlue = new THREE.PointLight(0x3b82f6, 22, 26);
  rimBlue.position.set(-5.5, 3.5, -3);
  const rimOrange = new THREE.PointLight(0xf97316, 20, 26);
  rimOrange.position.set(5, 2.8, 4);
  scene.add(sun, fill, rimBlue, rimOrange);

  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  const wearingCourse = new THREE.Mesh(
    new THREE.BoxGeometry(6.0, 0.18, 12.8),
    new THREE.MeshStandardMaterial({ color: 0x131a29, roughness: 0.7, metalness: 0.25 })
  );
  wearingCourse.position.y = -0.09;

  const binderLayer = new THREE.Mesh(
    new THREE.BoxGeometry(5.94, 0.22, 12.74),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88 })
  );
  binderLayer.position.y = -0.29;

  const subBaseWire = new THREE.Mesh(
    new THREE.BoxGeometry(5.98, 0.42, 12.78),
    new THREE.MeshBasicMaterial({ color: 0x3b82f6, wireframe: true, transparent: true, opacity: 0.22 })
  );
  subBaseWire.position.y = -0.62;

  for (const [cx, col] of [
    [-2.92, 0x3b82f6],
    [2.92, 0xf97316],
  ]) {
    const curb = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.16, 12.8),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.45 })
    );
    curb.position.set(cx, 0.06, 0);
    stageGroup.add(curb);
  }
  stageGroup.add(wearingCourse, binderLayer, subBaseWire);

  const dashes = [];
  const dashGeo = new THREE.PlaneGeometry(0.16, 1.15);
  dashGeo.rotateX(-Math.PI / 2);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Mesh(dashGeo, dashMat);
    d.position.set(0, 0.015, -5.2 + i * 2.2);
    stageGroup.add(d);
    dashes.push(d);
  }

  const car = instantiateMercedes(() => {
    if (reduced && visible) renderer.render(scene, camera);
  });
  car.group.position.set(-1.0, 0, -2.0);
  stageGroup.add(car.group);

  const laserBar = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 0.07),
    new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
  );
  laserBar.rotation.x = -Math.PI / 2;
  laserBar.position.set(-1.0, 0.03, 2.2);
  stageGroup.add(laserBar);

  const potholeA = buildHighEndPothole(1.12);
  potholeA.group.position.set(-0.92, 0.01, 2.75);
  const potholeB = buildHighEndPothole(0.78);
  potholeB.group.position.set(1.32, 0.01, -0.35);
  const potholeC = buildHighEndPothole(0.6);
  potholeC.group.position.set(0.95, 0.01, 4.35);
  stageGroup.add(potholeA.group, potholeB.group, potholeC.group);
  const stagePotholes = [potholeA, potholeB, potholeC];
  const defaultStagePositions = [
    { x: -0.92, z: 2.75, scale: 1.0 },
    { x: 1.32, z: -0.35, scale: 1.0 },
    { x: 0.95, z: 4.35, scale: 1.0 },
  ];

  function updateIncidents(nearby = []) {
    const within150 = Array.isArray(nearby)
      ? nearby.filter((h) => Number.isFinite(h?.distanceM) && h.distanceM <= 150).slice(0, 3)
      : [];
    if (!within150.length) {
      stagePotholes.forEach((p, i) => {
        p.group.visible = true;
        p.group.position.set(defaultStagePositions[i].x, 0.01, defaultStagePositions[i].z);
        p.group.scale.setScalar(defaultStagePositions[i].scale);
      });
      return;
    }
    stagePotholes.forEach((p, i) => {
      const item = within150[i];
      if (!item) {
        p.group.visible = false;
        return;
      }
      p.group.visible = true;
      const mappedZ = Math.max(0.6, Math.min(5.2, 0.6 + (item.distanceM / 150) * 4.6));
      const mappedX = Number.isFinite(item.lateralOffset)
        ? Math.max(-2.1, Math.min(2.1, item.lateralOffset * 1.8))
        : -0.92 + i * 0.95;
      p.group.position.set(mappedX, 0.01, mappedZ);
      p.group.scale.setScalar(1);
    });
  }

  let mode = "scan";
  let yaw = 0.68;
  let pitch = 0.38;
  const targetLook = new THREE.Vector3(0, 0.55, 0.6);
  const targetCamPos = new THREE.Vector3();
  let targetDist = 8.9;

  const PRESETS = {
    scan: { yaw: 0.68, pitch: 0.38, dist: 8.9, look: new THREE.Vector3(0, 0.55, 0.6) },
    pothole: { yaw: 0.38, pitch: 0.48, dist: 4.3, look: new THREE.Vector3(-0.92, 0.32, 2.75) },
    vehicle: { yaw: 0.74, pitch: 0.28, dist: 5.7, look: new THREE.Vector3(-1.0, 0.85, -1.9) },
  };

  function setMode(nextMode) {
    if (!PRESETS[nextMode]) return;
    mode = nextMode;
    const p = PRESETS[nextMode];
    yaw = p.yaw;
    pitch = p.pitch;
    targetDist = p.dist;
    targetLook.copy(p.look);
  }

  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const onDown = (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    yaw -= dx * 0.01;
    pitch = Math.max(0.14, Math.min(1.15, pitch + dy * 0.008));
  };
  const onUp = () => {
    dragging = false;
  };
  canvas.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerup", onUp);

  let visible = true;
  let raf = null;
  let t = 0;
  const reduced = REDUCED_MOTION();

  function resize() {
    const w = canvas.clientWidth || 440;
    const h = canvas.clientHeight || 400;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (visible && canvas.clientWidth && canvas.clientHeight && !raf) {
      animate();
    }
  }
  resize();
  const ro = "ResizeObserver" in window ? new ResizeObserver(resize) : null;
  ro?.observe(canvas);

  function animate() {
    if (!visible || !canvas.clientWidth || !canvas.clientHeight) {
      raf = null;
      return;
    }
    t += 0.016;
    if (!reduced) {
      if (mode === "scan") {
        for (const d of dashes) {
          d.position.z -= 0.1;
          if (d.position.z < -6.2) d.position.z += 13.2;
        }
        for (const w of car.wheels) w.rotation.x += 0.18;
        car.group.position.y = Math.sin(t * 2.4) * 0.012;
      }
      laserBar.position.z = 0.6 + ((t * 1.9) % 4.2);

      potholeA.pulseRing.scale.setScalar(1 + 0.13 * Math.sin(t * 4.5));
      potholeB.pulseRing.scale.setScalar(1 + 0.13 * Math.cos(t * 4.0));
      potholeA.bboxMat.opacity = 0.65 + 0.35 * Math.sin(t * 6);
      potholeA.beacon.rotation.y += 0.05;
      potholeB.beacon.rotation.y -= 0.04;

      const sProg = (t * 1.2) % 1;
      potholeA.sonarRing.scale.setScalar(0.85 + sProg * 0.72);
      potholeA.sonarRing.material.opacity = (1 - sProg) * 0.62;

      if (!dragging && mode === "scan") {
        yaw += 0.0022;
      }
    }

    const cx = targetLook.x + Math.sin(yaw) * Math.cos(pitch) * targetDist;
    const cy = targetLook.y + Math.sin(pitch) * targetDist;
    const cz = targetLook.z + Math.cos(yaw) * Math.cos(pitch) * targetDist;
    targetCamPos.set(cx, cy, cz);
    camera.position.lerp(targetCamPos, 0.12);
    camera.lookAt(targetLook);

    renderer.render(scene, camera);
    if (!reduced) raf = requestAnimationFrame(animate);
  }

  const unobserve = observeVisibility(canvas, (v) => {
    visible = v;
    if (visible && !raf) animate();
  });
  animate();

  return {
    setMode,
    updateIncidents,
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      unobserve();
      ro?.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      renderer.dispose();
    },
  };
}

export function initDrivingTwin3D(canvas) {
  if (!canvas) return null;
  const renderer = createSafeRenderer(canvas);
  if (!renderer) return null;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0b1021, 0.05);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 60);
  camera.position.set(0, 2.45, -5.0);
  camera.lookAt(0, 0.6, 4);

  scene.add(new THREE.AmbientLight(0xf8fafc, 1.45));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 6, -2);
  scene.add(key);

  const lane = new THREE.Mesh(
    new THREE.PlaneGeometry(5.5, 36),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 })
  );
  lane.rotation.x = -Math.PI / 2;
  lane.position.z = 8;
  scene.add(lane);

  const laneDashes = [];
  const dGeo = new THREE.PlaneGeometry(0.12, 1.2);
  dGeo.rotateX(-Math.PI / 2);
  const dMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd });
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(dGeo, dMat);
    m.position.set(0, 0.02, -4 + i * 2.8);
    scene.add(m);
    laneDashes.push(m);
  }

  const car = instantiateMercedes(() => {
    if (reduced && visible && canvas.clientWidth && canvas.clientHeight) renderer.render(scene, camera);
  });
  car.group.scale.setScalar(0.66);
  car.group.position.set(0, 0, -0.4);
  scene.add(car.group);

  const hazardPool = [
    buildHighEndPothole(0.65),
    buildHighEndPothole(0.55),
    buildHighEndPothole(0.5),
  ];
  for (const h of hazardPool) {
    h.group.visible = false;
    scene.add(h.group);
  }

  let state = { driving: false, nearestHazardMeters: Infinity, hazards: [] };
  let visible = true;
  let raf = null;
  let t = 0;
  const reduced = REDUCED_MOTION();

  function resize() {
    const w = canvas.clientWidth || 230;
    const h = canvas.clientHeight || 124;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (visible && canvas.clientWidth && canvas.clientHeight && !raf) {
      animate();
    }
  }
  resize();
  const ro = "ResizeObserver" in window ? new ResizeObserver(resize) : null;
  ro?.observe(canvas);

  function applyTwinHazards() {
    const activeList = Array.isArray(state.hazards)
      ? state.hazards.filter((item) => Number.isFinite(item?.distanceM) && item.distanceM <= 150).slice(0, 3)
      : [];
    if (!activeList.length && Number.isFinite(state.nearestHazardMeters) && state.nearestHazardMeters <= 150) {
      activeList.push({ distanceM: state.nearestHazardMeters, lateralOffset: 0.35 });
    }

    hazardPool.forEach((h, idx) => {
      const item = activeList[idx];
      if (!item) {
        h.group.visible = false;
        return;
      }
      const targetZ = Math.max(2.0, Math.min(14.5, 2.0 + (item.distanceM / 150) * 12.0));
      const targetX = Number.isFinite(item.lateralOffset)
        ? Math.max(-1.35, Math.min(1.35, item.lateralOffset * 1.35))
        : idx === 0
        ? 0.45
        : idx === 1
        ? -0.55
        : 0.1;
      if (!h.group.visible || reduced) {
        h.group.position.set(targetX, 0.02, targetZ);
      } else {
        h.group.position.x += (targetX - h.group.position.x) * 0.25;
        h.group.position.z += (targetZ - h.group.position.z) * 0.25;
      }
      h.group.visible = true;
      if (!reduced) {
        h.pulseRing.scale.setScalar(1 + 0.16 * Math.sin(t * 5 + idx));
        const sProg = ((t * 1.4) + idx * 0.33) % 1;
        h.sonarRing.scale.setScalar(0.85 + sProg * 0.75);
        h.sonarRing.material.opacity = (1 - sProg) * 0.7;
        h.bboxMat.opacity = 0.7 + 0.3 * Math.sin(t * 7);
        h.beacon.rotation.y += 0.06;
      }
    });
  }

  function animate() {
    if (!visible || !canvas.clientWidth || !canvas.clientHeight) {
      raf = null;
      return;
    }
    t += 0.016;
    const speed = state.driving ? 0.17 : 0.045;
    if (!reduced) {
      for (const m of laneDashes) {
        m.position.z -= speed;
        if (m.position.z < -5) m.position.z += 28;
      }
      for (const w of car.wheels) w.rotation.x += speed * 1.6;
    }
    applyTwinHazards();
    renderer.render(scene, camera);
    if (!reduced) raf = requestAnimationFrame(animate);
  }

  const unobserve = observeVisibility(canvas, (v) => {
    visible = v;
    if (visible && !raf) animate();
  });
  animate();

  return {
    setState(next) {
      state = { ...state, ...next };
      if (reduced && visible && canvas.clientWidth && canvas.clientHeight) {
        applyTwinHazards();
        renderer.render(scene, camera);
      }
    },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      unobserve();
      ro?.disconnect();
      renderer.dispose();
    },
  };
}
