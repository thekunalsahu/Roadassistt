(() => {
  const OPENCV_URL = '/roadassist/assets/vendor/opencv/opencv.js';
  const ORT_URL = '/roadassist/assets/vendor/onnxruntime/ort.min.js';
  const ORT_WASM_PATH = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/';
  const LOCAL_MODEL_URL = '/roadassist/assets/models/pothole2v_320.onnx';
  const MODEL_URL = 'https://huggingface.co/tahaUgan/pothole-yolo11n/resolve/5cc2892b1366ca3c70d4ef4b13f1a940dddb2cc5/pothole2v_320.onnx';
  const INPUT_SIZE = 320;
  const PLANE = INPUT_SIZE * INPUT_SIZE;
  const POTHOLE_CONF = 0.18;
  const MANHOLE_CONF = 0.48;
  const NMS_IOU = 0.45;
  const MAX_DETECTIONS = 5;

  let cvPromise = null;
  let ortPromise = null;
  let modelBytesPromise = null;
  let sessionPromise = null;
  let initPromise = null;
  let initMode = null;
  const scriptPromises = new Map();

  // Reused offscreen preprocessing buffers (zero per-frame GC allocation)
  let prepCanvas = null;
  let prepCtx = null;
  const tensorBuffer = new Float32Array(PLANE * 3);

  // Reused OpenCV fallback canvas
  let cvCanvas = null;
  let cvCtx = null;

  // Lightweight IoU temporal tracker for live camera stability
  let trackState = [];

  function ensurePrepCanvas() {
    if (!prepCanvas) {
      prepCanvas = document.createElement('canvas');
      prepCanvas.width = INPUT_SIZE;
      prepCanvas.height = INPUT_SIZE;
      prepCtx = prepCanvas.getContext('2d', { willReadFrequently: true });
    }
    return prepCtx;
  }

  function loadScript(src, ready) {
    if (ready()) return Promise.resolve();
    if (scriptPromises.has(src)) return scriptPromises.get(src);
    return new Promise((resolve, reject) => {
      const scripts = Array.from(document.querySelectorAll('script[data-roadassist-src]'));
      const existing = scripts.find(item => item.dataset.roadassistSrc === src);
      const script = existing || document.createElement('script');
      if (existing?.dataset.roadassistLoaded === 'true') { resolve(); return; }
      const onLoad = () => { script.dataset.roadassistLoaded = 'true'; resolve(); };
      const onError = () => {
        script.remove();
        scriptPromises.delete(src);
        reject(new Error(`Could not load vision library (${new URL(src, location.href).hostname}).`));
      };
      if (existing) {
        script.addEventListener('load', onLoad, { once: true });
        script.addEventListener('error', onError, { once: true });
        return;
      }
      script.async = true;
      script.src = src;
      script.dataset.roadassistSrc = src;
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });
      document.head.appendChild(script);
    }).then(
      value => {
        scriptPromises.set(src, Promise.resolve(value));
        return value;
      },
      error => {
        scriptPromises.delete(src);
        throw error;
      },
    );
  }

  function loadOpenCV() {
    if (!cvPromise) {
      cvPromise = (async () => {
        await loadScript(OPENCV_URL, () => Boolean(window.cv));
        let api = window.cv;
        if (typeof api === 'function') {
          api = await api();
        }
        if (api && !api.Mat) {
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('OpenCV initialization timed out.')), 20000);
            const finish = (resolved) => {
              clearTimeout(timeout);
              if (resolved && resolved.Mat) api = resolved;
              resolve();
            };
            if (api.calledRun) {
              finish(api);
            } else if (typeof api.then === 'function') {
              api.then(finish);
            } else {
              const prev = api.onRuntimeInitialized;
              api.onRuntimeInitialized = () => {
                prev?.();
                finish(api);
              };
            }
          });
        }
        if (api && 'then' in api) {
          try { delete api.then; } catch { /* ignore */ }
        }
        if (!api || !api.Mat) throw new Error('OpenCV did not initialize on this device.');
        window.cv = api;
        return api;
      })().catch(error => {
        cvPromise = null;
        throw error;
      });
    }
    return cvPromise;
  }

  function loadONNXRuntime() {
    if (window.ort?.InferenceSession) return Promise.resolve(window.ort);
    if (!ortPromise) {
      ortPromise = loadScript(ORT_URL, () => Boolean(window.ort?.InferenceSession))
        .then(() => {
          const ort = window.ort;
          ort.env.wasm.wasmPaths = ORT_WASM_PATH;
          ort.env.wasm.numThreads = 1;
          ort.env.wasm.simd = true;
          ort.env.wasm.proxy = false;
          return ort;
        })
        .catch(error => {
          ortPromise = null;
          throw error;
        });
    }
    return ortPromise;
  }

  function fetchModelBytes() {
    if (!modelBytesPromise) {
      modelBytesPromise = (async () => {
        for (const url of [LOCAL_MODEL_URL, MODEL_URL]) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 30000);
          try {
            const res = await fetch(url, { mode: 'cors', cache: 'force-cache', signal: controller.signal });
            if (res.ok) return await res.arrayBuffer();
          } catch {
            // Try fallback URL
          } finally {
            clearTimeout(timeoutId);
          }
        }
        throw new Error('Pothole model download failed.');
      })().catch(error => {
        modelBytesPromise = null;
        throw error;
      });
    }
    return modelBytesPromise;
  }

  async function warmupSession(ort, session) {
    try {
      const dummy = new ort.Tensor('float32', tensorBuffer, [1, 3, INPUT_SIZE, INPUT_SIZE]);
      const inputName = session.inputNames[0];
      await session.run({ [inputName]: dummy });
      dummy.dispose?.();
    } catch {
      // Non-fatal warmup failure
    }
  }

  async function initialize(onProgress = () => {}) {
    if (initMode === 'yolo' && sessionPromise) {
      const session = await sessionPromise;
      return { cv: null, session, mode: 'yolo' };
    }
    if (initPromise) {
      return initPromise;
    }

    initPromise = (async () => {
      onProgress('Loading fast YOLO11n engine…');
      try {
        // Load ONNX Runtime and model bytes in parallel for fast startup
        const [ort, modelBytes] = await Promise.all([
          loadONNXRuntime(),
          fetchModelBytes(),
        ]);
        if (!sessionPromise) {
          onProgress('Preparing YOLO11n on device…');
          sessionPromise = ort.InferenceSession.create(modelBytes, {
            executionProviders: ['wasm'],
            graphOptimizationLevel: 'all',
          }).then(async (session) => {
            await warmupSession(ort, session);
            return session;
          }).catch(error => {
            sessionPromise = null;
            throw error;
          });
        }
        const session = await sessionPromise;
        initMode = 'yolo';
        return { cv: null, session, mode: 'yolo' };
      } catch (err) {
        console.warn('YOLO runtime unavailable, lazy-loading OpenCV fallback:', err?.message || err);
        onProgress('Loading OpenCV fallback detector…');
        const cv = await loadOpenCV();
        initMode = 'opencv';
        return { cv, session: null, mode: 'opencv' };
      }
    })().catch(error => {
      initPromise = null;
      throw error;
    });

    return initPromise;
  }

  function prepareInputFast(media) {
    const frameWidth = media.videoWidth || media.naturalWidth || media.width;
    const frameHeight = media.videoHeight || media.naturalHeight || media.height;
    if (!frameWidth || !frameHeight) return null;

    const scale = Math.min(INPUT_SIZE / frameWidth, INPUT_SIZE / frameHeight);
    const resizedWidth = Math.max(1, Math.round(frameWidth * scale));
    const resizedHeight = Math.max(1, Math.round(frameHeight * scale));
    const padX = Math.floor((INPUT_SIZE - resizedWidth) / 2);
    const padY = Math.floor((INPUT_SIZE - resizedHeight) / 2);

    const ctx = ensurePrepCanvas();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = 'rgb(114, 114, 114)';
    ctx.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
    ctx.drawImage(media, padX, padY, resizedWidth, resizedHeight);

    const data = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
    const inv255 = 1 / 255;
    const p2 = PLANE * 2;
    for (let i = 0, p = 0; i < PLANE; i++, p += 4) {
      tensorBuffer[i] = data[p] * inv255;
      tensorBuffer[PLANE + i] = data[p + 1] * inv255;
      tensorBuffer[p2 + i] = data[p + 2] * inv255;
    }

    return { tensor: tensorBuffer, scale, padX, padY, frameWidth, frameHeight };
  }

  function intersectionOverUnion(a, b) {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    const overlap = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return overlap / (a.w * a.h + b.w * b.h - overlap || 1);
  }

  /**
   * Monocular road-plane estimate of pothole distance ahead of vehicle, physical dimensions, and crater depth.
   */
  function estimateGeometry(left, top, w, h, frameWidth, frameHeight) {
    const yBottomNorm = Math.min(0.98, Math.max(0.42, (top + h) / frameHeight));
    const distanceM = Number(Math.min(25, Math.max(1.5, 1.35 / Math.max(0.06, yBottomNorm - 0.36))).toFixed(1));
    const rawWidthCm = Math.round((w / frameWidth) * Math.min(distanceM, 10) * 28);
    const rawHeightCm = Math.round((h / frameHeight) * Math.min(distanceM, 10) * 32);
    const widthCm = Math.min(180, Math.max(15, rawWidthCm));
    const heightCm = Math.min(120, Math.max(10, rawHeightCm));
    const frameFraction = (w * h) / (frameWidth * frameHeight);
    const depthCm = Math.round(Math.min(20, Math.max(3, 2.5 + Math.sqrt(frameFraction) * 32)));
    const size = frameFraction < 0.02 ? 'Small' : frameFraction < 0.07 ? 'Medium' : 'Large';
    const lateralOffset = Number((((left + w / 2) / frameWidth - 0.5) * 2).toFixed(2));
    return { distanceM, widthCm, heightCm, depthCm, size, frameFraction, lateralOffset };
  }

  function decode(output, frame) {
    const dims = output.dims;
    if (!dims || dims.length !== 3 || dims[0] !== 1) throw new Error('Unexpected YOLO output shape.');
    const channelFirst = dims[1] < dims[2];
    const channels = channelFirst ? dims[1] : dims[2];
    const count = channelFirst ? dims[2] : dims[1];
    if (channels < 5) throw new Error('The pothole model returned an unsupported output.');

    // End-to-end NMS exports have [1, <=1000, 6] as [x1, y1, x2, y2, score, class].
    const endToEnd = channels === 6 && count <= 1000;
    const data = output.data;
    const value = channelFirst
      ? (channel, index) => data[channel * count + index]
      : (channel, index) => data[index * channels + channel];

    const candidates = [];
    for (let i = 0; i < count; i++) {
      let classId = 0;
      let confidence = value(4, i);

      if (endToEnd) {
        classId = Math.round(value(5, i));
        const minConf = classId === 0 ? POTHOLE_CONF : MANHOLE_CONF;
        if (classId > 1 || !Number.isFinite(confidence) || confidence < minConf) continue;
      } else {
        if (channels > 5) {
          for (let c = 5; c < channels; c++) {
            const s = value(c, i);
            if (s > confidence) {
              confidence = s;
              classId = c - 4;
            }
          }
        }
        const minConf = classId === 0 ? POTHOLE_CONF : MANHOLE_CONF;
        if (classId > 1 || !Number.isFinite(confidence) || confidence < minConf) continue;
      }

      const rawX = value(0, i), rawY = value(1, i), rawW = value(2, i), rawH = value(3, i);
      const normalized = Math.max(Math.abs(rawX), Math.abs(rawY), Math.abs(rawW), Math.abs(rawH)) <= 2;
      const units = normalized ? INPUT_SIZE : 1;
      const x1 = ((endToEnd ? rawX : rawX - rawW / 2) * units - frame.padX) / frame.scale;
      const y1 = ((endToEnd ? rawY : rawY - rawH / 2) * units - frame.padY) / frame.scale;
      const x2 = ((endToEnd ? rawW : rawX + rawW / 2) * units - frame.padX) / frame.scale;
      const y2 = ((endToEnd ? rawH : rawY + rawH / 2) * units - frame.padY) / frame.scale;

      const left = Math.max(0, Math.min(frame.frameWidth, x1));
      const top = Math.max(0, Math.min(frame.frameHeight, y1));
      const right = Math.max(0, Math.min(frame.frameWidth, x2));
      const bottom = Math.max(0, Math.min(frame.frameHeight, y2));
      if (right - left < 8 || bottom - top < 8) continue;

      const w = right - left, h = bottom - top;
      const geom = estimateGeometry(left, top, w, h, frame.frameWidth, frame.frameHeight);
      candidates.push({
        x: left,
        y: top,
        w,
        h,
        classId,
        label: classId === 1 ? 'Manhole' : 'Pothole',
        confidence,
        pxW: Math.round(w),
        pxH: Math.round(h),
        detectorSource: 'yolo',
        ...geom,
      });
    }

    candidates.sort((a, b) => b.confidence - a.confidence);
    const kept = [];
    for (const candidate of candidates) {
      if (kept.some(item => item.classId === candidate.classId && intersectionOverUnion(item, candidate) > NMS_IOU)) continue;
      kept.push(candidate);
      if (kept.length === MAX_DETECTIONS) break;
    }
    return kept;
  }

  function resetTracking() {
    trackState = [];
  }

  function smoothDetections(detections, frameWidth, frameHeight) {
    const matched = new Set();
    const nextTracks = [];

    for (const det of detections) {
      let bestIdx = -1;
      let bestIoU = 0.25;
      for (let i = 0; i < trackState.length; i++) {
        if (matched.has(i)) continue;
        const prev = trackState[i];
        if (prev.classId !== det.classId) continue;
        const iou = intersectionOverUnion(prev, det);
        if (iou > bestIoU) {
          bestIoU = iou;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) {
        matched.add(bestIdx);
        const prev = trackState[bestIdx];
        const alpha = 0.62;
        const x = prev.x + (det.x - prev.x) * alpha;
        const y = prev.y + (det.y - prev.y) * alpha;
        const w = prev.w + (det.w - prev.w) * alpha;
        const h = prev.h + (det.h - prev.h) * alpha;
        const confidence = prev.confidence + (det.confidence - prev.confidence) * alpha;
        const geom = estimateGeometry(x, y, w, h, frameWidth, frameHeight);
        nextTracks.push({
          ...det,
          x,
          y,
          w,
          h,
          confidence,
          pxW: Math.round(w),
          pxH: Math.round(h),
          ...geom,
          hits: (prev.hits || 1) + 1,
          missed: 0,
        });
      } else {
        nextTracks.push({ ...det, hits: 1, missed: 0 });
      }
    }

    // Brief 1-frame hold for established tracks to suppress flicker
    for (let i = 0; i < trackState.length; i++) {
      if (matched.has(i)) continue;
      const prev = trackState[i];
      if ((prev.hits || 1) >= 2 && (prev.missed || 0) < 1) {
        nextTracks.push({ ...prev, missed: (prev.missed || 0) + 1 });
      }
    }

    nextTracks.sort((a, b) => b.confidence - a.confidence);
    trackState = nextTracks.slice(0, MAX_DETECTIONS);
    return trackState.map(item => ({ ...item }));
  }

  function detectWithOpenCV(cv, media) {
    const frameWidth = media.videoWidth || media.naturalWidth || media.width;
    const frameHeight = media.videoHeight || media.naturalHeight || media.height;
    if (!frameWidth || !frameHeight) return [];

    const workW = 320;
    const scale = workW / frameWidth;
    const workH = Math.max(120, Math.round(frameHeight * scale));
    const roiTop = Math.floor(workH * 0.35);
    const roiH = workH - roiTop;

    if (!cvCanvas) {
      cvCanvas = document.createElement('canvas');
      cvCtx = cvCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (cvCanvas.width !== workW) cvCanvas.width = workW;
    if (cvCanvas.height !== workH) cvCanvas.height = workH;
    cvCtx.drawImage(media, 0, 0, workW, workH);

    let src, roi, gray, blurred, blackhat, thresh, closed, kernel, closeKernel, contours, hierarchy;
    try {
      src = cv.imread(cvCanvas);
      roi = src.roi(new cv.Rect(0, roiTop, workW, roiH));
      gray = new cv.Mat();
      blurred = new cv.Mat();
      blackhat = new cv.Mat();
      thresh = new cv.Mat();
      closed = new cv.Mat();
      cv.cvtColor(roi, gray, cv.COLOR_RGBA2GRAY);
      cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
      kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(21, 21));
      cv.morphologyEx(blurred, blackhat, cv.MORPH_BLACKHAT, kernel);
      cv.threshold(blackhat, thresh, 28, 255, cv.THRESH_BINARY);
      closeKernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7));
      cv.morphologyEx(thresh, closed, cv.MORPH_CLOSE, closeKernel);

      contours = new cv.MatVector();
      hierarchy = new cv.Mat();
      cv.findContours(closed, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

      const candidates = [];
      const minArea = workW * roiH * 0.01;
      const maxArea = workW * roiH * 0.4;
      for (let i = 0; i < contours.size(); i++) {
        const cnt = contours.get(i);
        const area = cv.contourArea(cnt);
        if (area < minArea || area > maxArea) {
          cnt.delete();
          continue;
        }
        const rect = cv.boundingRect(cnt);
        cnt.delete();
        const aspect = rect.width / Math.max(1, rect.height);
        if (aspect < 0.45 || aspect > 4.2) continue;
        const fillRatio = area / Math.max(1, rect.width * rect.height);
        if (fillRatio < 0.42) continue;

        const left = rect.x / scale;
        const top = (rect.y + roiTop) / scale;
        const w = rect.width / scale;
        const h = rect.height / scale;
        const confidence = Math.min(0.86, Math.max(0.32, fillRatio * 0.65 + (area / maxArea) * 0.35));
        const geom = estimateGeometry(left, top, w, h, frameWidth, frameHeight);
        candidates.push({
          x: left,
          y: top,
          w,
          h,
          classId: 0,
          label: 'Pothole',
          confidence,
          pxW: Math.round(w),
          pxH: Math.round(h),
          detectorSource: 'opencv',
          ...geom,
        });
      }

      candidates.sort((a, b) => b.confidence - a.confidence);
      const kept = [];
      for (const c of candidates) {
        if (kept.some(item => intersectionOverUnion(item, c) > NMS_IOU)) continue;
        kept.push(c);
        if (kept.length === MAX_DETECTIONS) break;
      }
      return kept;
    } finally {
      src?.delete();
      roi?.delete();
      gray?.delete();
      blurred?.delete();
      blackhat?.delete();
      thresh?.delete();
      closed?.delete();
      kernel?.delete();
      closeKernel?.delete();
      contours?.delete();
      hierarchy?.delete();
    }
  }

  async function detect(media, onProgress, options = {}) {
    const smooth = Boolean(options.smooth);
    if (media && 'readyState' in media && (media.readyState < 2 || !media.videoWidth)) {
      const empty = [];
      empty.inferenceMs = 0;
      empty.mode = initMode || 'loading';
      return empty;
    }

    const { cv, session, mode } = await initialize(onProgress);
    const t0 = performance.now();

    let boxes;
    if (!session) {
      boxes = detectWithOpenCV(cv, media);
    } else {
      const frame = prepareInputFast(media);
      if (!frame) {
        const empty = [];
        empty.inferenceMs = 0;
        empty.mode = mode;
        return empty;
      }
      const ort = window.ort;
      const inputName = session.inputNames[0];
      const outputName = session.outputNames[0];
      const tensor = new ort.Tensor('float32', frame.tensor, [1, 3, INPUT_SIZE, INPUT_SIZE]);
      try {
        const outputs = await session.run({ [inputName]: tensor });
        boxes = decode(outputs[outputName], frame);
      } finally {
        tensor.dispose?.();
      }
    }

    const frameW = media.videoWidth || media.naturalWidth || media.width;
    const frameH = media.videoHeight || media.naturalHeight || media.height;
    const finalBoxes = smooth && frameW && frameH ? smoothDetections(boxes, frameW, frameH) : boxes;
    finalBoxes.inferenceMs = Math.max(1, Math.round(performance.now() - t0));
    finalBoxes.mode = mode;
    return finalBoxes;
  }

  window.RoadAssistVision = { initialize, detect, resetTracking };
})();
