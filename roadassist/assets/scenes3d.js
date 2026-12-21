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

export function initHero3D(canvas) {
  if (!canvas) return null;
  const renderer = createSafeRenderer(canvas);
  if (!renderer) return null;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x080c18, 0.025);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(4.35, 2.55, 7.6);
  camera.lookAt(0, 0.65, 1.1);

  scene.add(new THREE.AmbientLight(0xf8fafc, 1.45));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.6);
  keyLight.position.set(6, 11, 6);
  const fillLight = new THREE.DirectionalLight(0xdbeafe, 1.3);
  fillLight.position.set(-6, 5, 4);
  const blueRim = new THREE.PointLight(0x60a5fa, 22, 28);
  blueRim.position.set(-5.5, 3.5, 4);
  const warmRim = new THREE.PointLight(0xf97316, 18, 28);
  warmRim.position.set(5, 3.2, -3);
  scene.add(keyLight, fillLight, blueRim, warmRim);

  const roadSurface = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 46),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.68, metalness: 0.22 })
  );
  roadSurface.rotation.x = -Math.PI / 2;
  scene.add(roadSurface);

  const dashes = [];
  const dashGeo = new THREE.PlaneGeometry(0.16, 1.45);
  dashGeo.rotateX(-Math.PI / 2);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.92 });
  for (let i = 0; i < 11; i++) {
    const dash = new THREE.Mesh(dashGeo, dashMat);
    dash.position.set(0, 0.025, -14 + i * 3.1);
    scene.add(dash);
    dashes.push(dash);
  }

  const leftEdge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 44), new THREE.MeshBasicMaterial({ color: 0x3b82f6 }));
  leftEdge.position.set(-2.75, 0.04, 0);
  const rightEdge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 44), new THREE.MeshBasicMaterial({ color: 0xf97316 }));
  rightEdge.position.set(2.75, 0.04, 0);
  scene.add(leftEdge, rightEdge);

  const car = instantiateMercedes(() => {
    if (reduced && visible) renderer.render(scene, camera);
  });
  car.group.position.set(-0.3, 0, -1.25);
  scene.add(car.group);

  const laserSweep = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 0.08),
    new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
  );
  laserSweep.rotation.x = -Math.PI / 2;
  laserSweep.position.set(0, 0.035, 3.5);
  scene.add(laserSweep);

  const pothole = buildHighEndPothole(0.95);
  pothole.group.position.set(0.75, 0.01, 4.4);
  scene.add(pothole.group);

  let pointerX = 0;
  let pointerY = 0;
  const onPointer = (e) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
  };
  canvas.addEventListener("pointermove", onPointer, { passive: true });

  function resize() {
    const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 600;
    const h = canvas.clientHeight || canvas.parentElement?.clientHeight || 420;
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
  const reduced = REDUCED_MOTION();

  function frame() {
    if (!visible) {
      raf = null;
      return;
    }
    t += 0.016;
    if (!reduced) {
      for (const dash of dashes) {
        dash.position.z -= 0.16;
        if (dash.position.z < -15) dash.position.z += 34.1;
      }
      for (const w of car.wheels) w.rotation.x += 0.22;
      car.group.position.y = Math.sin(t * 2.5) * 0.012;

      laserSweep.position.z = 2.0 + ((t * 2.2) % 4.8);
      pothole.group.position.z -= 0.072;
      if (pothole.group.position.z < -4.2) {
        pothole.group.position.z = 11.4;
        pothole.group.position.x = Math.sin(t) > 0 ? 0.78 : -0.72;
      }
      const inScan = pothole.group.position.z > 0.2 && pothole.group.position.z < 7.4;
      pothole.bbox.visible = inScan;
      pothole.beacon.visible = inScan;
      pothole.bboxMat.opacity = inScan ? 0.68 + 0.32 * Math.sin(t * 8) : 0;
      pothole.pulseRing.scale.setScalar(1 + 0.14 * Math.sin(t * 5));
      const sProg = (t * 1.4) % 1;
      pothole.sonarRing.scale.setScalar(0.85 + sProg * 0.7);
      pothole.sonarRing.material.opacity = (1 - sProg) * 0.65;
      pothole.beacon.rotation.y += 0.05;
    }

    camera.position.x += (4.35 + pointerX * 1.1 - camera.position.x) * 0.05;
    camera.position.y += (2.55 - pointerY * 0.55 - camera.position.y) * 0.05;
    camera.lookAt(0, 0.65, 1.1);

    renderer.render(scene, camera);
    if (!reduced) raf = requestAnimationFrame(frame);
  }

  const unobserve = observeVisibility(canvas, (isVis) => {
    visible = isVis;
    if (visible && !raf) frame();
  });
  frame();

  return () => {
    if (raf) cancelAnimationFrame(raf);
    unobserve();
    ro?.disconnect();
    canvas.removeEventListener("pointermove", onPointer);
    renderer.dispose();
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
