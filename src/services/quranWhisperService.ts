import { decodeBlobTo16kMonoFloat32 } from '../utils/audioResample';

const HARAKAT_MODE_PREF_KEY = 'hifz_ustad_harakat_mode_v1';
const WHISPER_CACHED_KEY = 'hifz_ustad_whisper_cached_v1';

export type WhisperModelStatus = 'idle' | 'restoring' | 'loading' | 'ready' | 'error';

export interface WhisperProgress {
  percent: number;
  file: string;
}

export interface LiveChunkProgress {
  completedChunks: number;
  pendingChunks: number;
  confirmedTranscript: string;
  interimTranscript: string;
  transcript: string;
}

type StatusListener = (
  status: WhisperModelStatus,
  progress: WhisperProgress,
  error?: string,
) => void;

let workerInstance: Worker | null = null;
let currentStatus: WhisperModelStatus = 'idle';
let currentProgress: WhisperProgress = { percent: 0, file: '' };
let currentError = '';
let loadPromise: Promise<void> | null = null;

const listeners = new Set<StatusListener>();
const pendingTranscriptions = new Map<
  string,
  { resolve: (text: string) => void; reject: (err: Error) => void }
>();

function notifyListeners() {
  for (const cb of listeners) {
    cb(currentStatus, currentProgress, currentError || undefined);
  }
}

export function getSavedHarakatModePreference(): boolean {
  try {
    return localStorage.getItem(HARAKAT_MODE_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveHarakatModePreference(enabled: boolean): void {
  try {
    localStorage.setItem(HARAKAT_MODE_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota error
  }
}

export function wasWhisperPreviouslyCached(): boolean {
  try {
    return localStorage.getItem(WHISPER_CACHED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function isLikelyLowMemoryDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2;
}

export function getWhisperState(): {
  status: WhisperModelStatus;
  progress: WhisperProgress;
  error: string;
} {
  return {
    status: currentStatus,
    progress: currentProgress,
    error: currentError,
  };
}

export function subscribeWhisperStatus(listener: StatusListener): () => void {
  listeners.add(listener);
  listener(currentStatus, currentProgress, currentError || undefined);
  return () => {
    listeners.delete(listener);
  };
}

function requestPersistentBrowserStorage() {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    void navigator.storage.persist().catch(() => {});
  }
}

/**
 * Enhanced browser microphone constraints for noisy madrasa environments.
 */
export const ENHANCED_MIC_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
};

/**
 * Builds a multi-stage Web Audio voice-isolation chain for noisy madrasa environments:
 * - High-pass 130Hz: cuts ceiling fan hum (50/60/120Hz), AC rumble & wind
 * - Low-mid notch 240Hz (-3.5dB): reduces room drone & distant chatter murmur
 * - Presence peaking 2100Hz (+3.5dB): lifts Arabic consonant & vowel clarity above noise
 * - Low-pass 4300Hz: cuts sharp background static/hiss while keeping Arabic sibilants intact
 * - Compressor: evens out quiet voices in noisy rooms without clipping
 */
export function buildNoiseFilterChain(
  ctx: AudioContext,
  source: MediaStreamAudioSourceNode,
): { output: AudioNode; disconnect: () => void } {
  const highPass = ctx.createBiquadFilter();
  highPass.type = 'highpass';
  highPass.frequency.value = 130;
  highPass.Q.value = 0.85;

  const lowMidCut = ctx.createBiquadFilter();
  lowMidCut.type = 'peaking';
  lowMidCut.frequency.value = 240;
  lowMidCut.Q.value = 0.9;
  lowMidCut.gain.value = -3.5;

  const clarity = ctx.createBiquadFilter();
  clarity.type = 'peaking';
  clarity.frequency.value = 2100;
  clarity.Q.value = 0.9;
  clarity.gain.value = 3.5;

  const lowPass = ctx.createBiquadFilter();
  lowPass.type = 'lowpass';
  lowPass.frequency.value = 4300;
  lowPass.Q.value = 0.75;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -24;
  compressor.knee.value = 18;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.14;

  source.connect(highPass);
  highPass.connect(lowMidCut);
  lowMidCut.connect(clarity);
  clarity.connect(lowPass);
  lowPass.connect(compressor);

  return {
    output: compressor,
    disconnect: () => {
      try {
        source.disconnect();
        highPass.disconnect();
        lowMidCut.disconnect();
        clarity.disconnect();
        lowPass.disconnect();
        compressor.disconnect();
      } catch {
        // ignore
      }
    },
  };
}

function ensureWorker(): Worker {
  if (workerInstance) return workerInstance;

  const worker = new Worker(new URL('../workers/quranWhisper.worker.ts', import.meta.url), {
    type: 'module',
  });

  worker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as {
      type: string;
      percent?: number;
      file?: string;
      id?: string;
      text?: string;
      error?: string;
    };

    if (data.type === 'restoring') {
      currentStatus = 'restoring';
      currentError = '';
      notifyListeners();
      return;
    }

    if (data.type === 'progress') {
      currentStatus = 'loading';
      currentProgress = {
        percent: data.percent ?? currentProgress.percent,
        file: data.file ?? currentProgress.file,
      };
      notifyListeners();
      return;
    }

    if (data.type === 'ready') {
      currentStatus = 'ready';
      currentProgress = { ...currentProgress, percent: 100 };
      currentError = '';
      try {
        localStorage.setItem(WHISPER_CACHED_KEY, 'true');
      } catch {
        // ignore
      }
      notifyListeners();
      return;
    }

    if (data.type === 'error') {
      currentStatus = 'error';
      currentError =
        data.error ||
        'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।';
      loadPromise = null;
      notifyListeners();
      return;
    }

    if (data.type === 'result' && data.id) {
      const pending = pendingTranscriptions.get(data.id);
      if (pending) {
        pendingTranscriptions.delete(data.id);
        pending.resolve(data.text ?? '');
      }
      return;
    }

    if (data.type === 'transcribe-error' && data.id) {
      const pending = pendingTranscriptions.get(data.id);
      if (pending) {
        pendingTranscriptions.delete(data.id);
        pending.reject(
          new Error(
            data.error ||
              'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
          ),
        );
      }
    }
  });

  worker.addEventListener('error', () => {
    currentStatus = 'error';
    currentError =
      'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।';
    loadPromise = null;
    for (const [id, pending] of pendingTranscriptions.entries()) {
      pendingTranscriptions.delete(id);
      pending.reject(new Error(currentError));
    }
    notifyListeners();
  });

  workerInstance = worker;
  return worker;
}

export function loadQuranWhisperModel(): Promise<void> {
  if (currentStatus === 'ready') {
    return Promise.resolve();
  }
  if (loadPromise) {
    return loadPromise;
  }

  requestPersistentBrowserStorage();

  const cachedHint = wasWhisperPreviouslyCached();
  currentStatus = cachedHint ? 'restoring' : 'loading';
  currentError = '';
  currentProgress = { percent: cachedHint ? 0 : 1, file: '' };
  notifyListeners();

  loadPromise = new Promise<void>((resolve, reject) => {
    const worker = ensureWorker();
    const handleOnce = (event: MessageEvent) => {
      const data = event.data as { type?: string; error?: string };
      if (data.type === 'ready') {
        worker.removeEventListener('message', handleOnce);
        resolve();
      } else if (data.type === 'error') {
        worker.removeEventListener('message', handleOnce);
        loadPromise = null;
        reject(
          new Error(
            data.error ||
              'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
          ),
        );
      }
    };
    worker.addEventListener('message', handleOnce);
    worker.postMessage({ type: 'load' });
  });

  return loadPromise;
}

/**
 * Downsamples a raw mono PCM buffer from device sample rate (e.g. 48kHz/44.1kHz) to 16kHz.
 */
export function downsampleTo16k(input: Float32Array, inputSampleRate: number): Float32Array {
  const targetRate = 16000;
  if (inputSampleRate === targetRate || input.length === 0) {
    return new Float32Array(input);
  }
  const ratio = inputSampleRate / targetRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const srcIdx = i * ratio;
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(idx0 + 1, input.length - 1);
    const frac = srcIdx - idx0;
    output[i] = input[idx0] * (1 - frac) + input[idx1] * frac;
  }
  return output;
}

/**
 * Adaptive noise-floor silence trimming + soft noise gate + peak normalization for 16kHz mono PCM.
 * Automatically adapts to noisy madrasa rooms (fans/ambient noise), attenuates non-speech noise frames,
 * normalizes quiet voices cleanly, and trims dead pauses to cut Whisper inference time.
 */
export function trimSilenceFromPcm16k(pcm: Float32Array): Float32Array {
  const FRAME_SIZE = 320; // 20 ms at 16 kHz
  const PAD_FRAMES = 9; // 180 ms padding around speech
  const MAX_INTERNAL_SILENCE_FRAMES = 14; // 280 ms before compressing pause
  const KEPT_PAUSE_FRAMES = 10; // 200 ms natural breath pause kept

  const totalFrames = Math.floor(pcm.length / FRAME_SIZE);
  if (totalFrames === 0) return new Float32Array(0);

  const frameRms = new Float32Array(totalFrames);
  let peakFrameRms = 0;
  for (let f = 0; f < totalFrames; f++) {
    let sumSq = 0;
    const start = f * FRAME_SIZE;
    for (let k = 0; k < FRAME_SIZE; k++) {
      const s = pcm[start + k];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / FRAME_SIZE);
    frameRms[f] = rms;
    if (rms > peakFrameRms) peakFrameRms = rms;
  }

  // Truly dead microphone
  if (peakFrameRms < 0.005) {
    return new Float32Array(0);
  }

  // Estimate ambient noise floor from 5th percentile so continuous speech never poisons the noise floor
  const sortedRms = Float32Array.from(frameRms).sort();
  const noiseFloorRms = sortedRms[Math.floor(totalFrames * 0.05)] ?? 0;

  // Flat unmodulated steady hum (like a fan/AC with almost zero speech modulation)
  if (peakFrameRms < 0.018 && peakFrameRms <= noiseFloorRms * 1.28) {
    return new Float32Array(0);
  }

  // Separate speech detection threshold from noise-suppression reference so voice is always heard even in noise
  const hasSilenceContrast = peakFrameRms > noiseFloorRms * 1.32;
  const adaptiveThreshold = hasSilenceContrast
    ? Math.max(0.006, Math.min(0.045, noiseFloorRms * 1.24 + 0.0015))
    : Math.min(0.011, peakFrameRms * 0.35);

  const voiced = new Uint8Array(totalFrames);
  let voicedCount = 0;
  for (let f = 0; f < totalFrames; f++) {
    if (frameRms[f] >= adaptiveThreshold) {
      voiced[f] = 1;
      voicedCount++;
    }
  }

  // Skip chunks that have less than 160ms of actual voice above noise floor
  if (voicedCount < 8) {
    return new Float32Array(0);
  }

  // Expand voiced regions by PAD_FRAMES on each side
  const keep = new Uint8Array(totalFrames);
  let firstKept = totalFrames;
  let lastKept = -1;

  for (let f = 0; f < totalFrames; f++) {
    if (voiced[f] === 1) {
      const from = Math.max(0, f - PAD_FRAMES);
      const to = Math.min(totalFrames - 1, f + PAD_FRAMES);
      for (let k = from; k <= to; k++) {
        keep[k] = 1;
      }
      if (from < firstKept) firstKept = from;
      if (to > lastKept) lastKept = to;
    }
  }

  if (firstKept > lastKept) return new Float32Array(0);

  const keptFrameIndices: number[] = [];
  let silentRun = 0;

  for (let f = firstKept; f <= lastKept; f++) {
    if (keep[f] === 1) {
      if (silentRun > MAX_INTERNAL_SILENCE_FRAMES) {
        const pauseStart = f - KEPT_PAUSE_FRAMES;
        for (let p = pauseStart; p < f; p++) {
          keptFrameIndices.push(p);
        }
      } else if (silentRun > 0) {
        for (let p = f - silentRun; p < f; p++) {
          keptFrameIndices.push(p);
        }
      }
      silentRun = 0;
      keptFrameIndices.push(f);
    } else {
      silentRun++;
    }
  }

  const out = new Float32Array(keptFrameIndices.length * FRAME_SIZE);
  let peak = 0;

  for (let idx = 0; idx < keptFrameIndices.length; idx++) {
    const frameIdx = keptFrameIndices[idx];
    const srcStart = frameIdx * FRAME_SIZE;
    const dstStart = idx * FRAME_SIZE;
    const r = frameRms[frameIdx];
    // Smooth Wiener-style noise attenuation: gently suppresses constant room noise without chopping soft speech
    let gain = 1;
    if (hasSilenceContrast && noiseFloorRms > 0.005) {
      if (voiced[frameIdx] === 1) {
        gain = Math.max(0.55, Math.min(1, (r - noiseFloorRms * 0.45) / (r + 1e-6)));
      } else if (keep[frameIdx] === 1) {
        gain = 0.35;
      } else {
        gain = 0.14;
      }
    } else {
      gain = voiced[frameIdx] === 1 ? 1 : keep[frameIdx] === 1 ? 0.5 : 0.16;
    }
    for (let k = 0; k < FRAME_SIZE; k++) {
      const v = pcm[srcStart + k] * gain;
      out[dstStart + k] = v;
      const absV = v < 0 ? -v : v;
      if (absV > peak) peak = absV;
    }
  }

  // Gentle peak normalization so soft recitations are crisp for Whisper even amidst room noise
  if (peak > 0.025 && peak < 0.72) {
    const normGain = Math.min(4.0, 0.85 / peak);
    for (let i = 0; i < out.length; i++) {
      out[i] = Math.max(-1, Math.min(1, out[i] * normGain));
    }
  }

  return out;
}

/**
 * Transcribes a single 16kHz mono Float32Array chunk inside the Quran Whisper worker.
 */
export async function transcribePcm16kChunk(pcm16k: Float32Array): Promise<string> {
  if (pcm16k.length < 3200) return '';
  await loadQuranWhisperModel();
  const worker = ensureWorker();
  const id = `asr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const copy = new Float32Array(pcm16k);

  return new Promise<string>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      if (pendingTranscriptions.has(id)) {
        pendingTranscriptions.delete(id);
        reject(
          new Error(
            'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
          ),
        );
      }
    }, 60000);

    pendingTranscriptions.set(id, {
      resolve: (text) => {
        window.clearTimeout(timeout);
        resolve(text);
      },
      reject: (err) => {
        window.clearTimeout(timeout);
        reject(err);
      },
    });

    worker.postMessage({ type: 'transcribe', id, audio: copy }, [copy.buffer]);
  });
}

/**
 * Live background chunked transcription session for Harakat mode with built-in Web Audio noise filtering.
 * Emits fast rolling interim Arabic words every ~1.2s while speaking, and splits finalized chunks cleanly
 * on natural ayah pauses (~3.5–9.5s) so Stop finishes in just a few seconds with accurate Harakat.
 */
export interface WhisperChunkSegment {
  startSample: number;
  endSample: number;
  text: string;
}

export interface WhisperSessionFinalResult {
  transcript: string;
  pcm16k: Float32Array;
  chunkSegments: WhisperChunkSegment[];
}

export class QuranWhisperLiveSession {
  private audioCtx: AudioContext | null = null;
  private filterChainDisconnect: (() => void) | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGainNode: GainNode | null = null;

  private recordedPieces: Float32Array[] = [];
  private recordedSampleCount = 0;
  private readonly maxRecordedSamples = 16000 * 300; // 5 min cap (~19MB)
  private bufferStartSample = 0;

  private bufferedPieces: Float32Array[] = [];
  private bufferedSamples = 0;
  private voicedSamplesInBuffer = 0;
  private samplesSinceLastPreview = 0;
  private hasEmittedInitialPreview = false;
  private trailingSilenceMs = 0;
  private ambientFloorRms = 0.005;

  private chunkQueue: Array<{ pcm: Float32Array; startSample: number; endSample: number }> = [];
  private isProcessingQueue = false;
  private isPreviewRunning = false;
  private previewDoneResolvers: Array<() => void> = [];
  private interimText = '';
  private lastPreviewText = '';
  private lastPreviewSampleCount = 0;
  private lastPreviewEpoch = -1;
  private completedTexts: string[] = [];
  private completedSegments: WhisperChunkSegment[] = [];
  private completedChunks = 0;
  private totalEnqueuedChunks = 0;
  private cancelled = false;
  private finalizing = false;
  private lastError: Error | null = null;
  private queueDoneResolvers: Array<() => void> = [];

  private onProgress?: (progress: LiveChunkProgress) => void;

  constructor(
    onProgress?: (progress: LiveChunkProgress) => void,
    onAudioCaptureFault?: () => void,
  ) {
    this.onProgress = onProgress;
    this.onAudioCaptureFault = onAudioCaptureFault;
  }

  private onAudioCaptureFault?: () => void;
  private consecutiveZeroFrames = 0;

  async start(stream: MediaStream, precreatedAudioCtx?: AudioContext | null): Promise<void> {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx && !precreatedAudioCtx) {
      throw new Error(
        'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
      );
    }

    const ctx = precreatedAudioCtx ?? new AudioCtx!();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    this.audioCtx = ctx;

    const source = ctx.createMediaStreamSource(stream);
    const chain = buildNoiseFilterChain(ctx, source);
    this.filterChainDisconnect = chain.disconnect;

    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    // Fast fallback preview (0.6s initial / 1.1s refresh) when parallel SpeechRecognition isn't available;
    // finalized chunks split on natural ayah pauses (4.0–14.5s) to keep Stop ultra-fast.
    const MIN_PAUSE_SPLIT_SAMPLES = Math.round(16000 * 4.0);
    const MAX_CHUNK_SAMPLES = Math.round(16000 * 14.5);
    const PAUSE_SILENCE_MS = 380;
    const MIN_FIRST_PREVIEW_SAMPLES = Math.round(16000 * 0.6);
    const PREVIEW_INTERVAL_SAMPLES = Math.round(16000 * 1.1);

    processor.onaudioprocess = (event) => {
      if (this.cancelled || this.finalizing) return;
      const channel = event.inputBuffer.getChannelData(0);
      const pcm16k = downsampleTo16k(channel, ctx.sampleRate);
      if (pcm16k.length === 0) return;

      let sumSq = 0;
      for (let i = 0; i < pcm16k.length; i++) {
        sumSq += pcm16k[i] * pcm16k[i];
      }
      const rms = Math.sqrt(sumSq / pcm16k.length);
      if (rms < 1e-6) {
        this.consecutiveZeroFrames++;
        if (this.consecutiveZeroFrames === 4 && this.onAudioCaptureFault) {
          this.onAudioCaptureFault();
        }
      } else {
        this.consecutiveZeroFrames = 0;
      }

      const frameMs = (pcm16k.length / 16000) * 1000;

      // Track ambient floor cleanly even in noisy rooms while detecting ayah pauses accurately
      if (rms < this.ambientFloorRms * 1.45) {
        this.ambientFloorRms = this.ambientFloorRms * 0.92 + rms * 0.08;
      } else {
        this.ambientFloorRms = this.ambientFloorRms * 0.998 + rms * 0.002;
      }
      const speechActivityThreshold = Math.max(0.004, Math.min(0.02, this.ambientFloorRms * 1.6));
      const pauseDetectThreshold = Math.max(0.008, Math.min(0.065, this.ambientFloorRms * 1.3));

      if (this.recordedSampleCount < this.maxRecordedSamples) {
        const remaining = this.maxRecordedSamples - this.recordedSampleCount;
        const pieceToKeep =
          pcm16k.length <= remaining ? pcm16k : pcm16k.subarray(0, remaining);
        this.recordedPieces.push(pieceToKeep);
        this.recordedSampleCount += pieceToKeep.length;
      }

      this.bufferedPieces.push(pcm16k);
      this.bufferedSamples += pcm16k.length;
      this.samplesSinceLastPreview += pcm16k.length;

      if (rms >= speechActivityThreshold) {
        this.voicedSamplesInBuffer += pcm16k.length;
      }
      if (rms >= pauseDetectThreshold) {
        this.trailingSilenceMs = 0;
      } else {
        this.trailingSilenceMs += frameMs;
      }

      const hitNaturalPause =
        this.bufferedSamples >= MIN_PAUSE_SPLIT_SAMPLES &&
        this.voicedSamplesInBuffer >= 16000 * 0.25 &&
        this.trailingSilenceMs >= PAUSE_SILENCE_MS;

      const hitHardCap = this.bufferedSamples >= MAX_CHUNK_SAMPLES;

      if (hitNaturalPause || hitHardCap) {
        this.flushBufferToQueue();
        return;
      }

      const readyForPreview = !this.hasEmittedInitialPreview
        ? this.bufferedSamples >= MIN_FIRST_PREVIEW_SAMPLES
        : this.samplesSinceLastPreview >= PREVIEW_INTERVAL_SAMPLES;

      if (
        readyForPreview &&
        !this.isProcessingQueue &&
        !this.isPreviewRunning &&
        this.chunkQueue.length === 0 &&
        this.voicedSamplesInBuffer >= 16000 * 0.12
      ) {
        this.hasEmittedInitialPreview = true;
        this.samplesSinceLastPreview = 0;
        this.triggerInterimPreview();
      }
    };

    chain.output.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);

    this.processorNode = processor;
    this.silentGainNode = silentGain;
  }

  private mergeCurrentBuffer(): Float32Array {
    const merged = new Float32Array(this.bufferedSamples);
    let offset = 0;
    for (const piece of this.bufferedPieces) {
      merged.set(piece, offset);
      offset += piece.length;
    }
    return merged;
  }

  private triggerInterimPreview() {
    if (this.cancelled || this.finalizing || this.isPreviewRunning || this.isProcessingQueue) {
      return;
    }
    const merged = this.mergeCurrentBuffer();
    const capturedSampleCount = this.bufferedSamples;
    const trimmed = trimSilenceFromPcm16k(merged);
    if (trimmed.length < 3200) return;

    const epochAtStart = this.totalEnqueuedChunks;
    this.isPreviewRunning = true;

    void transcribePcm16kChunk(trimmed)
      .then((text) => {
        const cleaned = text.trim();
        if (!this.cancelled && cleaned && this.totalEnqueuedChunks === epochAtStart) {
          this.lastPreviewText = cleaned;
          this.lastPreviewSampleCount = capturedSampleCount;
          this.lastPreviewEpoch = epochAtStart;
          if (!this.finalizing) {
            this.interimText = cleaned;
            this.emitProgress();
          }
        }
      })
      .catch(() => {
        // Non-fatal: finalized pass will still process the full audio
      })
      .finally(() => {
        this.isPreviewRunning = false;
        const resolvers = this.previewDoneResolvers.splice(0);
        for (const r of resolvers) r();
      });
  }

  private emitProgress() {
    if (!this.onProgress || this.cancelled) return;
    const pendingChunks = Math.max(0, this.totalEnqueuedChunks - this.completedChunks);
    const confirmedTranscript = this.completedTexts.join(' ').trim();
    const interimTranscript = this.interimText.trim();
    const transcript = [confirmedTranscript, interimTranscript].filter(Boolean).join(' ');
    this.onProgress({
      completedChunks: this.completedChunks,
      pendingChunks,
      confirmedTranscript,
      interimTranscript,
      transcript,
    });
  }

  private flushBufferToQueue() {
    if (this.bufferedSamples === 0) return;
    const chunkStart = this.bufferStartSample;
    const chunkEnd = chunkStart + this.bufferedSamples;
    this.bufferStartSample = chunkEnd;

    const merged = this.mergeCurrentBuffer();
    this.bufferedPieces = [];
    this.bufferedSamples = 0;
    this.voicedSamplesInBuffer = 0;
    this.samplesSinceLastPreview = 0;
    this.trailingSilenceMs = 0;
    this.lastPreviewText = '';
    this.lastPreviewSampleCount = 0;

    const trimmed = trimSilenceFromPcm16k(merged);
    if (trimmed.length < 3200) {
      this.interimText = '';
      return;
    }

    this.chunkQueue.push({ pcm: trimmed, startSample: chunkStart, endSample: chunkEnd });
    this.totalEnqueuedChunks++;
    this.emitProgress();
    void this.drainQueue();
  }

  private async drainQueue() {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    try {
      while (this.chunkQueue.length > 0 && !this.cancelled) {
        const item = this.chunkQueue.shift()!;
        try {
          const text = (await transcribePcm16kChunk(item.pcm)).trim();
          if (text) {
            this.completedTexts.push(text);
            this.completedSegments.push({
              startSample: item.startSample,
              endSample: item.endSample,
              text,
            });
          }
          // Clear interim only once the newly confirmed chunk replaces it (or if no new buffer is held)
          if (this.chunkQueue.length === 0) {
            this.interimText = '';
          }
        } catch (err) {
          this.lastError = err instanceof Error ? err : new Error(String(err));
        } finally {
          this.completedChunks++;
          this.emitProgress();
        }
      }
    } finally {
      this.isProcessingQueue = false;
      const resolvers = this.queueDoneResolvers.splice(0);
      for (const r of resolvers) r();
    }
  }

  private disconnectAudioNodes() {
    try {
      this.filterChainDisconnect?.();
      this.processorNode?.disconnect();
      this.silentGainNode?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.filterChainDisconnect = null;
    this.processorNode = null;
    this.silentGainNode = null;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  private mergeRecordedPcm(): Float32Array {
    const merged = new Float32Array(this.recordedSampleCount);
    let offset = 0;
    for (const piece of this.recordedPieces) {
      merged.set(piece, offset);
      offset += piece.length;
    }
    return merged;
  }

  async stopAndFinalizeWithAudio(): Promise<WhisperSessionFinalResult> {
    this.finalizing = true;
    this.disconnectAudioNodes();
    this.interimText = '';

    if (this.isPreviewRunning) {
      await new Promise<void>((resolve) => {
        this.previewDoneResolvers.push(resolve);
      });
    }

    // Reuse the latest preview directly if <=0.45s of tail audio remains since preview capture
    const uncoveredSamples = this.bufferedSamples - this.lastPreviewSampleCount;
    if (
      this.lastPreviewEpoch === this.totalEnqueuedChunks &&
      this.lastPreviewText &&
      uncoveredSamples <= Math.round(16000 * 0.45)
    ) {
      const segStart = this.bufferStartSample;
      const segEnd = segStart + this.bufferedSamples;
      this.bufferStartSample = segEnd;
      this.completedTexts.push(this.lastPreviewText);
      this.completedSegments.push({
        startSample: segStart,
        endSample: segEnd,
        text: this.lastPreviewText,
      });
      this.bufferedPieces = [];
      this.bufferedSamples = 0;
      this.lastPreviewText = '';
    } else {
      this.flushBufferToQueue();
    }

    if (this.isProcessingQueue || this.chunkQueue.length > 0) {
      await new Promise<void>((resolve) => {
        this.queueDoneResolvers.push(resolve);
        void this.drainQueue();
      });
    }

    const combined = this.completedTexts.join(' ').trim();
    if (!combined && this.lastError) {
      throw this.lastError;
    }

    const pcm16k = this.mergeRecordedPcm();
    this.recordedPieces = [];
    return {
      transcript: combined,
      pcm16k,
      chunkSegments: [...this.completedSegments],
    };
  }

  async stopAndFinalize(): Promise<string> {
    const res = await this.stopAndFinalizeWithAudio();
    return res.transcript;
  }

  cancel() {
    this.cancelled = true;
    this.finalizing = true;
    this.disconnectAudioNodes();
    this.recordedPieces = [];
    this.recordedSampleCount = 0;
    this.bufferedPieces = [];
    this.bufferedSamples = 0;
    this.chunkQueue = [];
    this.interimText = '';
    const pResolvers = this.previewDoneResolvers.splice(0);
    for (const r of pResolvers) r();
    const resolvers = this.queueDoneResolvers.splice(0);
    for (const r of resolvers) r();
  }
}

export async function decodeAudioBlobToFull16kMono(blob: Blob): Promise<Float32Array> {
  return decodeBlobTo16kMonoFloat32(blob);
}

export async function decodeAudioBlobTo16kMono(blob: Blob): Promise<Float32Array> {
  const fullPcm = await decodeAudioBlobToFull16kMono(blob);
  return trimSilenceFromPcm16k(fullPcm);
}

export async function transcribeWithQuranWhisper(audioBlob: Blob): Promise<string> {
  const pcm16k = await decodeAudioBlobTo16kMono(audioBlob);
  if (pcm16k.length < 3200) return '';
  const MAX_SAMPLES = 16000 * 14;
  const parts: string[] = [];
  for (let offset = 0; offset < pcm16k.length; offset += MAX_SAMPLES) {
    const slice = pcm16k.subarray(offset, Math.min(offset + MAX_SAMPLES, pcm16k.length));
    const txt = (await transcribePcm16kChunk(slice)).trim();
    if (txt) parts.push(txt);
  }
  return parts.join(' ').trim();
}
