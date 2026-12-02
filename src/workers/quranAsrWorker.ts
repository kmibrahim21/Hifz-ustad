import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

// Frame-synchronous Wav2Vec2-CTC Quran model with full Arabic harakat — cannot auto-fill skipped words
const MODEL_ID = 'mostafanewir70/quran-recitation-ctc-onnx';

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
        dtype: 'q4',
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

function trimSilenceAndCheckVoice(audio: Float32Array): {
  trimmed: Float32Array;
  activeSec: number;
  peakRms: number;
} {
  const SAMPLE_RATE = 16000;
  const FRAME_SIZE = 320; // 20ms frames at 16kHz
  const SILENCE_RMS_THRESHOLD = 0.012;
  const PAD_SAMPLES = Math.round(SAMPLE_RATE * 0.15); // ~150ms padding around voiced speech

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
        message:
          'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
        detail,
      });
    }
    return;
  }

  if (msg.type === 'transcribe') {
    try {
      // 1. Silence Trimmer & Voice Activity Check so pure silence returns empty string
      const { trimmed } = trimSilenceAndCheckVoice(msg.audio);
      if (trimmed.length === 0) {
        self.postMessage({
          type: 'result',
          id: msg.id,
          text: '',
        });
        return;
      }

      const asr = await getAsrPipeline();
      const durationSec = trimmed.length / 16000;

      // 2. Wav2Vec2-CTC inference — NEVER pass Whisper-only options (language, task, etc.)
      const output: unknown =
        durationSec > 18
          ? await asr(trimmed, {
              chunk_length_s: 15,
              stride_length_s: 2,
            } as Parameters<AutomaticSpeechRecognitionPipeline>[1])
          : await asr(trimmed);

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
        message:
          'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
        detail,
      });
    }
  }
});
