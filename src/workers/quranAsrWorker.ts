import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

const MODEL_ID = 'Mustanad/whisper-base-ar-quran-onnx';

// Download quantized ONNX model once from Hugging Face Hub and store in browser cache for offline use
env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = true;

// Keep ONNX WASM threads safe on static hosts and load heavy .wasm runtime from jsDelivr CDN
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

let asrPipelinePromise: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

interface ProgressPayload {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

interface WorkerLoadMessage {
  type: 'load';
}

interface WorkerTranscribeMessage {
  type: 'transcribe';
  id?: string;
  audio: Float32Array;
}

type WorkerIncomingMessage = WorkerLoadMessage | WorkerTranscribeMessage;

const fileProgress = new Map<string, { loaded: number; total: number }>();

function handleProgress(info: ProgressPayload) {
  if (
    info.file &&
    typeof info.loaded === 'number' &&
    typeof info.total === 'number' &&
    info.total > 0
  ) {
    fileProgress.set(info.file, { loaded: info.loaded, total: info.total });
  }

  let totalLoaded = 0;
  let totalBytes = 0;
  for (const entry of fileProgress.values()) {
    totalLoaded += entry.loaded;
    totalBytes += entry.total;
  }

  const progress =
    totalBytes > 0
      ? Math.min(99, Math.round((totalLoaded / totalBytes) * 100))
      : typeof info.progress === 'number'
        ? Math.min(99, Math.round(info.progress))
        : 0;

  self.postMessage({
    type: 'progress',
    progress,
    status: info.status ?? 'downloading',
  });
}

async function getAsrPipeline(): Promise<AutomaticSpeechRecognitionPipeline> {
  if (!asrPipelinePromise) {
    fileProgress.clear();
    asrPipelinePromise = (
      pipeline('automatic-speech-recognition', MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: handleProgress,
      }) as Promise<AutomaticSpeechRecognitionPipeline>
    ).catch((err) => {
      asrPipelinePromise = null;
      throw err;
    });
  }
  return asrPipelinePromise;
}

self.addEventListener('message', async (event: MessageEvent<WorkerIncomingMessage>) => {
  const msg = event.data;

  if (msg.type === 'load') {
    try {
      await getAsrPipeline();
      self.postMessage({ type: 'progress', progress: 100, status: 'ready' });
      self.postMessage({ type: 'ready' });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      self.postMessage({
        type: 'error',
        message: 'কুরআন AI মডেল লোড করা যায়নি। ইন্টারনেট সংযোগ ও ফোনের মেমোরি পরীক্ষা করুন।',
        detail,
      });
    }
    return;
  }

  if (msg.type === 'transcribe') {
    try {
      const asr = await getAsrPipeline();
      const durationSec = msg.audio.length / 16000;

      // Never pass expected ayah text or initial prompt so real Hifz mistakes are faithfully detected
      let output: unknown;
      if (durationSec > 25) {
        output = await asr(msg.audio, {
          chunk_length_s: 24,
          stride_length_s: 4,
          return_timestamps: false,
        });
      } else {
        output = await asr(msg.audio, {
          return_timestamps: false,
        });
      }

      let text = '';
      if (Array.isArray(output)) {
        text = output
          .map((item) =>
            item && typeof item === 'object' && 'text' in item
              ? String((item as { text?: unknown }).text ?? '')
              : '',
          )
          .join(' ')
          .trim();
      } else if (output && typeof output === 'object' && 'text' in output) {
        text = String((output as { text?: unknown }).text ?? '').trim();
      }

      self.postMessage({
        type: 'result',
        id: msg.id,
        text,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      self.postMessage({
        type: 'error',
        id: msg.id,
        message: 'কুরআন AI অডিও বিশ্লেষণ করতে পারেনি। প্রয়োজনে দ্রুত মোডে চেষ্টা করুন।',
        detail,
      });
    }
  }
});
