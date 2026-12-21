(() => {
  const OPENCV_URL = '/roadassist/assets/vendor/opencv/opencv.js';
  const ORT_URL = '/roadassist/assets/vendor/onnxruntime/ort.min.js';
  const ORT_WASM_PATH = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/';
  const LOCAL_MODEL_URL = '/roadassist/assets/models/pothole2v_320.onnx';
  const MODEL_URL = 'https://huggingface.co/tahaUgan/pothole-yolo11n/resolve/5cc2892b1366ca3c70d4ef4b13f1a940dddb2cc5/pothole2v_320.onnx';
  const INPUT_SIZE = 320;
  let cvPromise = null;
  let ortPromise = null;
  let sessionPromise = null;
  const scriptPromises = new Map();

  function loadScript(src, ready) {
    if (ready()) return Promise.resolve();
    if (scriptPromises.has(src)) return scriptPromises.get(src);
    return new Promise((resolve, reject) => {
      const scripts = Array.from(document.querySelectorAll('script[data-roadassist-src]'));
      const existing = scripts.find(item => item.dataset.roadassistSrc === src);
      const script = existing || document.createElement('script');
      if (existing?.dataset.roadassistLoaded === 'true') { resolve(); return; }
      const onLoad = () => { script.dataset.roadassistLoaded = 'true'; resolve(); };
      const onError = () => { script.remove(); scriptPromises.delete(src); reject(new Error(`Could not load vision library (${new URL(src, location.href).hostname}).`)); };
      if (existing) { script.addEventListener('load', onLoad, { once: true }); script.addEventListener('error', onError, { once: true }); return; }
      script.async = true; script.src = src; script.dataset.roadassistSrc = src; script.addEventListener('load', onLoad, { once: true }); script.addEventListener('error', onError, { once: true }); document.head.appendChild(script);
    }).then(value => {
      scriptPromises.set(src, Promise.resolve(value));
      return value;
    }, error => {
      scriptPromises.delete(src);
      throw error;
    });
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
        // OpenCV.js sets Module.then without deleting it, which causes async Promise loops if kept.
        if (api && 'then' in api) {
          try { delete api.then; } catch { /* ignore */ }
        }
        if (!api || !api.Mat) throw new Error('OpenCV did not initialize on this device. Retry after checking your connection.');
        window.cv = api;
        return api;
      })().catch(error => { cvPromise = null; throw error; });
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
          return ort;
        })
        .catch(error => { ortPromise = null; throw error; });
    }
    return ortPromise;
  }

  async function initialize(onProgress = () => {}) {
    onProgress('Loading OpenCV…');
    const cv = await loadOpenCV();
    let session = null;
    try {
      onProgress('Loading YOLO runtime…');
      const ort = await loadONNXRuntime();
      if (!sessionPromise) {
        sessionPromise = (async () => {
          onProgress('Loading pothole YOLO model…');
          let response;
          for (const url of [LOCAL_MODEL_URL, MODEL_URL]) {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 45000);
            try {
              const res = await fetch(url, { mode: 'cors', cache: 'force-cache', signal: controller.signal });
              if (res.ok) {
                response = res;
                break;
              }
            } catch {
              // Try fallback URL
            } finally {
              clearTimeout(timeoutId);
            }
          }
          if (!response) throw new Error('Pothole model download failed.');
          const modelBytes = await response.arrayBuffer();
          onProgress('Preparing YOLO on this device…');
          return ort.InferenceSession.create(modelBytes, {
            executionProviders: ['wasm'],
            graphOptimizationLevel: 'all',
          });
        })().catch(error => { sessionPromise = null; throw error; });
      }
      session = await sessionPromise;
    } catch (err) {
      console.warn('YOLO unavailable, using OpenCV detector fallback:', err?.message || err);
    }
    return { cv, session, mode: session ? 'yolo' : 'opencv' };
  }

  function prepareInput(cv, media) {
    const frameWidth = media.videoWidth || media.naturalWidth || media.width;
    const frameHeight = media.videoHeight || media.naturalHeight || media.height;
    if (!frameWidth || !frameHeight) throw new Error('Waiting for a camera frame.');

    const scale = Math.min(INPUT_SIZE / frameWidth, INPUT_SIZE / frameHeight);
    const resizedWidth = Math.max(1, Math.round(frameWidth * scale));
    const resizedHeight = Math.max(1, Math.round(frameHeight * scale));
    const padX = Math.floor((INPUT_SIZE - resizedWidth) / 2);
    const padY = Math.floor((INPUT_SIZE - resizedHeight) / 2);
    const canvas = document.createElement('canvas');
    canvas.width = resizedWidth;
    canvas.height = resizedHeight;
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(media, 0, 0, resizedWidth, resizedHeight);

    let source, padded, rgb;
    try {
      source = cv.imread(canvas);
      padded = new cv.Mat();
      rgb = new cv.Mat();
      cv.copyMakeBorder(
        source,
        padded,
        padY,
        INPUT_SIZE - resizedHeight - padY,
        padX,
        INPUT_SIZE - resizedWidth - padX,
        cv.BORDER_CONSTANT,
        new cv.Scalar(114, 114, 114, 255),
      );
      cv.cvtColor(padded, rgb, cv.COLOR_RGBA2RGB);
      const pixels = rgb.data;
      const plane = INPUT_SIZE * INPUT_SIZE;
      const tensor = new Float32Array(plane * 3);
      for (let i = 0, p = 0; i < plane; i++, p += 3) {
        tensor[i] = pixels[p] / 255;
        tensor[plane + i] = pixels[p + 1] / 255;
        tensor[plane * 2 + i] = pixels[p + 2] / 255;
      }
      return { tensor, scale, padX, padY, frameWidth, frameHeight };
    } finally {
      source?.delete();
      padded?.delete();
      rgb?.delete();
    }
  }

  function intersectionOverUnion(a, b) {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    const overlap = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return overlap / (a.w * a.h + b.w * b.h - overlap || 1);
  }

  /**
   * Monocular road-plane estimate of pothole distance ahead of vehicle, physical height/width, and crater depth.
   */
  function estimateGeometry(left, top, w, h, frameWidth, frameHeight) {
    const yBottomNorm = Math.min(0.98, Math.max(0.42, (top + h) / frameHeight));
    const distanceM = Number(Math.min(25, Math.max(1.5, 1.35 / Math.max(0.06, yBottomNorm - 0.36))).toFixed(1));
    const widthCm = Math.max(12, Math.round((w / frameWidth) * distanceM * 105));
    const heightCm = Math.max(8, Math.round((h / frameHeight) * distanceM * 78));
    const frameFraction = (w * h) / (frameWidth * frameHeight);
    const depthCm = Math.round(Math.min(22, Math.max(3, 2.5 + Math.sqrt(frameFraction) * 36)));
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
    const value = (channel, index) => channelFirst
      ? output.data[channel * count + index]
      : output.data[index * channels + channel];

    const candidates = [];
    for (let i = 0; i < count; i++) {
      let confidence = value(4, i);
      if (!endToEnd && channels > 5) {
        for (let c = 5; c < channels; c++) {
          const s = value(c, i);
          if (s > confidence) confidence = s;
        }
      }
      if (!Number.isFinite(confidence) || confidence < 0.12) continue;
      if (endToEnd && Math.round(value(5, i)) !== 0) continue;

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
      if (right - left < 6 || bottom - top < 6) continue;

      const w = right - left, h = bottom - top;
      const geom = estimateGeometry(left, top, w, h, frame.frameWidth, frame.frameHeight);
      candidates.push({
        x: left,
        y: top,
        w,
        h,
        confidence,
        pxW: Math.round(w),
        pxH: Math.round(h),
        ...geom,
      });
    }

    candidates.sort((a, b) => b.confidence - a.confidence);
    const kept = [];
    for (const candidate of candidates) {
      if (kept.some(item => intersectionOverUnion(item, candidate) > 0.45)) continue;
      kept.push(candidate);
      if (kept.length === 5) break;
    }
    return kept;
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

    const canvas = document.createElement('canvas');
    canvas.width = workW;
    canvas.height = workH;
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(media, 0, 0, workW, workH);

    let src, roi, gray, blurred, blackhat, thresh, closed, kernel, closeKernel, contours, hierarchy;
    try {
      src = cv.imread(canvas);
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
      cv.threshold(blackhat, thresh, 24, 255, cv.THRESH_BINARY);
      closeKernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7));
      cv.morphologyEx(thresh, closed, cv.MORPH_CLOSE, closeKernel);

      contours = new cv.MatVector();
      hierarchy = new cv.Mat();
      cv.findContours(closed, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

      const candidates = [];
      const minArea = workW * roiH * 0.008;
      const maxArea = workW * roiH * 0.45;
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
        if (aspect < 0.4 || aspect > 4.5) continue;
        const fillRatio = area / Math.max(1, rect.width * rect.height);
        if (fillRatio < 0.35) continue;

        const left = rect.x / scale;
        const top = (rect.y + roiTop) / scale;
        const w = rect.width / scale;
        const h = rect.height / scale;
        const confidence = Math.min(0.88, Math.max(0.32, fillRatio * 0.65 + (area / maxArea) * 0.35));
        const geom = estimateGeometry(left, top, w, h, frameWidth, frameHeight);
        candidates.push({
          x: left,
          y: top,
          w,
          h,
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
        if (kept.some(item => intersectionOverUnion(item, c) > 0.45)) continue;
        kept.push(c);
        if (kept.length === 5) break;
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

  async function detect(media, onProgress) {
    if (media && 'readyState' in media && (media.readyState < 2 || !media.videoWidth)) {
      return [];
    }
    const { cv, session } = await initialize(onProgress);
    if (!session) {
      return detectWithOpenCV(cv, media);
    }
    const frame = prepareInput(cv, media);
    const ort = window.ort;
    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];
    const tensor = new ort.Tensor('float32', frame.tensor, [1, 3, INPUT_SIZE, INPUT_SIZE]);
    try {
      const outputs = await session.run({ [inputName]: tensor });
      const yoloBoxes = decode(outputs[outputName], frame);
      if (yoloBoxes.length > 0) return yoloBoxes;
      return detectWithOpenCV(cv, media);
    } finally {
      tensor.dispose?.();
    }
  }

  window.RoadAssistVision = { initialize, detect };
})();
