import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

const MODEL_ID = 'Mustanad/whisper-base-ar-quran-onnx';
const IDB_NAME = 'hifz_whisper_onnx_cache_v1';
const IDB_STORE = 'files';

// Always fetch quantized ONNX weights from Hugging Face Hub on first run and cache permanently
env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = true;

// Optimize ONNX Runtime WASM threading safely and load heavy .wasm runtime from jsDelivr CDN
const onnxWasm = (
  env.backends as unknown as {
    onnx?: { wasm?: { numThreads?: number; proxy?: boolean; wasmPaths?: string } };
  }
)?.onnx?.wasm;
if (onnxWasm) {
  onnxWasm.wasmPaths =
    'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/';
  const hw = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  onnxWasm.numThreads =
    typeof self !== 'undefined' && self.crossOriginIsolated ? Math.min(4, hw) : 1;
}

let transcriberPromise: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
let cacheInitialized = false;
let usingIdbCache = false;

interface WorkerLoadRequest {
  type: 'load';
}

interface WorkerTranscribeRequest {
  type: 'transcribe';
  id: string;
  audio: Float32Array;
}

type WorkerRequest = WorkerLoadRequest | WorkerTranscribeRequest;

interface ProgressPayload {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

interface StoredCacheRecord {
  key: string;
  buffer: ArrayBuffer;
  contentType: string;
  status: number;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function createIdbCache() {
  const dbPromise = openIdb();

  return {
    async match(request: RequestInfo | URL): Promise<Response | undefined> {
      try {
        const key =
          typeof request === 'string'
            ? request
            : request instanceof URL
              ? request.href
              : request.url;
        const db = await dbPromise;
        const record = await new Promise<StoredCacheRecord | undefined>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(key);
          req.onsuccess = () => resolve(req.result as StoredCacheRecord | undefined);
          req.onerror = () => reject(req.error);
        });
        if (!record) return undefined;
        return new Response(record.buffer.slice(0), {
          status: record.status || 200,
          headers: record.contentType ? { 'content-type': record.contentType } : undefined,
        });
      } catch {
        return undefined;
      }
    },
    async put(request: RequestInfo | URL, response: Response): Promise<void> {
      try {
        const key =
          typeof request === 'string'
            ? request
            : request instanceof URL
              ? request.href
              : request.url;
        const cloned = response.clone();
        const buffer = await cloned.arrayBuffer();
        const contentType = cloned.headers.get('content-type') || 'application/octet-stream';
        const status = cloned.status || 200;
        const db = await dbPromise;
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put({
            key,
            buffer,
            contentType,
            status,
          } satisfies StoredCacheRecord);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch {
        // Ignore storage write error so inference still succeeds
      }
    },
  };
}

async function ensurePersistentCache(): Promise<void> {
  if (cacheInitialized) return;
  cacheInitialized = true;

  let webCacheWorks = false;
  if (typeof caches !== 'undefined') {
    try {
      await caches.open(env.cacheKey || 'transformers-cache');
      webCacheWorks = true;
    } catch {
      webCacheWorks = false;
    }
  }

  if (!webCacheWorks && typeof indexedDB !== 'undefined') {
    env.useBrowserCache = false;
    env.useCustomCache = true;
    env.customCache = createIdbCache();
    usingIdbCache = true;
  }
}

async function isModelCachedLocally(): Promise<boolean> {
  await ensurePersistentCache();

  const hasRequiredFiles = (urls: string[]): boolean => {
    let hasEncoder = false;
    let hasDecoder = false;
    for (const u of urls) {
      if (u.includes('whisper-base-ar-quran-onnx')) {
        if (u.includes('encoder_model_quantized.onnx')) hasEncoder = true;
        if (u.includes('decoder_model_merged_quantized.onnx')) hasDecoder = true;
      }
    }
    return hasEncoder && hasDecoder;
  };

  if (!usingIdbCache && typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(env.cacheKey || 'transformers-cache');
      const keys = await cache.keys();
      return hasRequiredFiles(keys.map((k) => k.url));
    } catch {
      return false;
    }
  }

  if (usingIdbCache && typeof indexedDB !== 'undefined') {
    try {
      const db = await openIdb();
      const keys = await new Promise<string[]>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAllKeys();
        req.onsuccess = () => resolve((req.result as unknown[]).map(String));
        req.onerror = () => reject(req.error);
      });
      return hasRequiredFiles(keys);
    } catch {
      return false;
    }
  }

  return false;
}

const fileProgressMap = new Map<string, { loaded: number; total: number }>();

function emitDownloadProgress(info: ProgressPayload, suppressDownloadUi: boolean) {
  if (suppressDownloadUi && info.status !== 'progress') {
    return;
  }

  if (
    info.file &&
    typeof info.loaded === 'number' &&
    typeof info.total === 'number' &&
    info.total > 0
  ) {
    fileProgressMap.set(info.file, { loaded: info.loaded, total: info.total });
  }

  let loadedBytes = 0;
  let totalBytes = 0;
  for (const entry of fileProgressMap.values()) {
    loadedBytes += entry.loaded;
    totalBytes += entry.total;
  }

  if (suppressDownloadUi && totalBytes === 0) {
    return;
  }

  const overallPercent =
    totalBytes > 0
      ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100))
      : typeof info.progress === 'number'
        ? Math.min(99, Math.round(info.progress))
        : 0;

  self.postMessage({
    type: 'progress',
    status: info.status ?? 'downloading',
    file: info.file ?? '',
    percent: overallPercent,
  });
}

async function getTranscriber(): Promise<AutomaticSpeechRecognitionPipeline> {
  if (!transcriberPromise) {
    fileProgressMap.clear();
    const alreadyCached = await isModelCachedLocally();
    if (alreadyCached) {
      self.postMessage({ type: 'restoring' });
    }

    transcriberPromise = (
      pipeline('automatic-speech-recognition', MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (info: ProgressPayload) => {
          emitDownloadProgress(info, alreadyCached);
        },
      }) as Promise<AutomaticSpeechRecognitionPipeline>
    ).catch((err) => {
      transcriberPromise = null;
      throw err;
    });
  }
  return transcriberPromise;
}

function trimSilenceAndCheckVoice(audio: Float32Array): {
  trimmed: Float32Array;
  activeSec: number;
  peakRms: number;
} {
  const SAMPLE_RATE = 16000;
  const FRAME_SIZE = 320; // 20ms frames at 16kHz
  const SILENCE_RMS_THRESHOLD = 0.012;
  const PAD_SAMPLES = Math.round(SAMPLE_RATE * 0.15);

  const totalFrames = Math.floor(audio.length / FRAME_SIZE);
  if (totalFrames === 0) {
    return { trimmed: new Float32Array(0), activeSec: 0, peakRms: 0 };
  }

  let firstVoicedFrame = -1;
  let lastVoicedFrame = -1;
  let voicedFrames = 0;
  let peakRms = 0;

  for (let f = 0; f < totalFrames; f++) {
    const offset = f * FRAME_SIZE;
    let sumSq = 0;
    for (let k = 0; k < FRAME_SIZE; k++) {
      const s = audio[offset + k];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / FRAME_SIZE);
    if (rms > peakRms) peakRms = rms;
    if (rms >= SILENCE_RMS_THRESHOLD) {
      if (firstVoicedFrame === -1) firstVoicedFrame = f;
      lastVoicedFrame = f;
      voicedFrames++;
    }
  }

  const activeSec = (voicedFrames * FRAME_SIZE) / SAMPLE_RATE;
  if (firstVoicedFrame === -1 || activeSec < 0.35 || peakRms < 0.015) {
    return { trimmed: new Float32Array(0), activeSec, peakRms };
  }

  const startSample = Math.max(0, firstVoicedFrame * FRAME_SIZE - PAD_SAMPLES);
  const endSample = Math.min(audio.length, (lastVoicedFrame + 1) * FRAME_SIZE + PAD_SAMPLES);
  return {
    trimmed: audio.slice(startSample, endSample),
    activeSec,
    peakRms,
  };
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  if (msg.type === 'load') {
    try {
      await getTranscriber();
      self.postMessage({ type: 'ready' });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      self.postMessage({
        type: 'error',
        error:
          'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
        detail,
      });
    }
    return;
  }

  if (msg.type === 'transcribe') {
    try {
      const { trimmed } = trimSilenceAndCheckVoice(msg.audio);
      if (trimmed.length === 0) {
        self.postMessage({
          type: 'result',
          id: msg.id,
          text: '',
        });
        return;
      }

      const asr = await getTranscriber();
      const durationSec = trimmed.length / 16000;

      const strictOptions: Record<string, unknown> = {
        language: 'arabic',
        task: 'transcribe',
        return_timestamps: false,
        condition_on_previous_text: false,
        no_repeat_ngram_size: 3,
        max_new_tokens: 224,
        ...(durationSec > 20 ? { chunk_length_s: 20, stride_length_s: 3 } : {}),
      };

      let rawResult: unknown;
      try {
        rawResult = await asr(trimmed, strictOptions as Parameters<AutomaticSpeechRecognitionPipeline>[1]);
      } catch {
        const safeOptions: Record<string, unknown> = {
          return_timestamps: false,
          condition_on_previous_text: false,
          no_repeat_ngram_size: 3,
          max_new_tokens: 224,
          ...(durationSec > 20 ? { chunk_length_s: 20, stride_length_s: 3 } : {}),
        };
        rawResult = await asr(trimmed, safeOptions as Parameters<AutomaticSpeechRecognitionPipeline>[1]);
      }

      let text = '';
      if (Array.isArray(rawResult)) {
        text = rawResult
          .map((item) =>
            item && typeof item === 'object' && 'text' in item
              ? String((item as { text?: unknown }).text ?? '')
              : '',
          )
          .join(' ')
          .trim();
      } else if (rawResult && typeof rawResult === 'object' && 'text' in rawResult) {
        text = String((rawResult as { text?: unknown }).text ?? '').trim();
      }

      self.postMessage({
        type: 'result',
        id: msg.id,
        text,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      self.postMessage({
        type: 'transcribe-error',
        id: msg.id,
        error:
          'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
        detail,
      });
    }
  }
});
