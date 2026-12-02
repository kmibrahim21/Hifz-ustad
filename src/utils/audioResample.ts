/**
 * Decodes a browser-recorded audio Blob (webm/opus, mp4/aac, ogg, wav) and
 * resamples it cleanly to 16,000 Hz mono Float32Array PCM for Whisper ONNX.
 */
export async function decodeBlobTo16kMonoFloat32(blob: Blob): Promise<Float32Array> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('এই ব্রাউজারে Web Audio API সমর্থিত নয়।');
  }

  const decodeCtx = new AudioCtx();
  try {
    const decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
    const targetSampleRate = 16000;
    const targetLength = Math.max(1, Math.ceil(decoded.duration * targetSampleRate));
    const offlineCtx = new OfflineAudioContext(1, targetLength, targetSampleRate);
    const source = offlineCtx.createBufferSource();
    source.buffer = decoded;
    source.connect(offlineCtx.destination);
    source.start(0);
    const rendered = await offlineCtx.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  } finally {
    await decodeCtx.close().catch(() => {});
  }
}

/**
 * Trims leading and trailing silence from 16kHz mono PCM while keeping gentle padding
 * around voiced recitation so uploads stay compact and Whisper never hallucinates on dead air.
 */
export function trimSilencePcm16k(
  audio: Float32Array,
  options?: {
    rmsThreshold?: number;
    minActiveSec?: number;
    minPeakRms?: number;
    padSec?: number;
  },
): {
  trimmed: Float32Array;
  activeSec: number;
  peakRms: number;
} {
  const SAMPLE_RATE = 16000;
  const FRAME_SIZE = 320; // 20ms frame
  const rmsThreshold = options?.rmsThreshold ?? 0.009;
  const minActiveSec = options?.minActiveSec ?? 0.25;
  const minPeakRms = options?.minPeakRms ?? 0.01;
  const padSamples = Math.round(SAMPLE_RATE * (options?.padSec ?? 0.2));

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
    if (rms >= rmsThreshold) {
      if (firstVoicedFrame === -1) firstVoicedFrame = f;
      lastVoicedFrame = f;
      voicedFrames++;
    }
  }

  const activeSec = (voicedFrames * FRAME_SIZE) / SAMPLE_RATE;
  if (firstVoicedFrame === -1 || activeSec < minActiveSec || peakRms < minPeakRms) {
    return { trimmed: new Float32Array(0), activeSec, peakRms };
  }

  const startSample = Math.max(0, firstVoicedFrame * FRAME_SIZE - padSamples);
  const endSample = Math.min(audio.length, (lastVoicedFrame + 1) * FRAME_SIZE + padSamples);
  return {
    trimmed: audio.slice(startSample, endSample),
    activeSec,
    peakRms,
  };
}

