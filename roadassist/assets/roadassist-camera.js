(() => {
  const OPENCV_URL = '/roadassist/assets/vendor/opencv/opencv.js';
  const ORT_URL = '/roadassist/assets/vendor/onnxruntime/ort.min.js';
  const ORT_WASM_PATH = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/';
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
      const onError = () => { script.remove(); scriptPromises.delete(src); reject(new Error(`Could not load the vision library: ${new URL(src, location.href).hostname}.`)); };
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
    if (!cvPromise) { cvPromise = (async () => { await loadScript(OPENCV_URL, () => Boolean(window.cv && window.cv.Mat)); let api = window.cv; if (api && typeof api.then === 'function') api = await api; if (!api || !api.Mat) throw new Error('OpenCV did not initialize on this phone. Retry after checking your connection.'); window.cv = api; return api; })().catch(error => { cvPromise = null; throw error; }); }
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
    onProgress('Loading YOLO runtime…');
    const ort = await loadONNXRuntime();
    if (!sessionPromise) {
      sessionPromise = (async () => {
        onProgress('Downloading the pothole model (about 10 MB) on this device…');
        const response = await fetch(MODEL_URL, { mode: 'cors', cache: 'force-cache' });
        if (!response.ok) throw new Error(`Pothole model download failed (${response.status}).`);
        const modelBytes = await response.arrayBuffer();
        onProgress('Preparing YOLO on this device…');
        return ort.InferenceSession.create(modelBytes, {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
        });
      })().catch(error => { sessionPromise = null; throw error; });
    }
    const session = await sessionPromise;
    return { cv, session };
  }

  function prepareInput(cv, video) {
    const frameWidth = video.videoWidth;
    const frameHeight = video.videoHeight;
    if (!frameWidth || !frameHeight) throw new Error('Waiting for a camera frame.');

    const scale = Math.min(INPUT_SIZE / frameWidth, INPUT_SIZE / frameHeight);
    const resizedWidth = Math.max(1, Math.round(frameWidth * scale));
    const resizedHeight = Math.max(1, Math.round(frameHeight * scale));
    const padX = Math.floor((INPUT_SIZE - resizedWidth) / 2);
    const padY = Math.floor((INPUT_SIZE - resizedHeight) / 2);
    const canvas = document.createElement('canvas');
    canvas.width = resizedWidth;
    canvas.height = resizedHeight;
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, resizedWidth, resizedHeight);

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

  function decode(output, frame) {
    const dims = output.dims;
    if (!dims || dims.length !== 3 || dims[0] !== 1) throw new Error('Unexpected YOLO output shape.');
    const channelFirst = dims[1] < dims[2];
    const channels = channelFirst ? dims[1] : dims[2];
    const count = channelFirst ? dims[2] : dims[1];
    if (channels < 5) throw new Error('The pothole model returned an unsupported output.');
    // Ultralytics exports usually return raw YOLO candidates (for 320 px, 2,100).
    // Also accept end-to-end exports with rows [x1, y1, x2, y2, score, class].
    const endToEnd = channels === 6 && count <= 1000;
    const value = (channel, index) => channelFirst
      ? output.data[channel * count + index]
      : output.data[index * channels + channel];
    const candidates = [];
    for (let i = 0; i < count; i++) {
      const confidence = value(4, i);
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
      if (right - left < 4 || bottom - top < 4) continue;
      const w = right - left, h = bottom - top;
      const frameFraction = (w * h) / (frame.frameWidth * frame.frameHeight);
      candidates.push({ x: left, y: top, w, h, confidence, pxW: Math.round(w), pxH: Math.round(h), size: frameFraction < 0.02 ? 'Small' : frameFraction < 0.07 ? 'Medium' : 'Large' });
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

  async function detect(video) {
    const { cv, session } = await initialize();
    const frame = prepareInput(cv, video);
    const ort = window.ort;
    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];
    const tensor = new ort.Tensor('float32', frame.tensor, [1, 3, INPUT_SIZE, INPUT_SIZE]);
    const outputs = await session.run({ [inputName]: tensor });
    return decode(outputs[outputName], frame);
  }

  window.RoadAssistVision = { initialize, detect };
})();
