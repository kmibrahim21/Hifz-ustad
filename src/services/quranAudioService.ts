let currentAudio: HTMLAudioElement | null = null;
let currentClipTimer: number | null = null;
let currentWebAudioSource: AudioBufferSourceNode | null = null;
let currentWebAudioStopCb: (() => void) | null = null;
let playbackAudioCtx: AudioContext | null = null;
let cachedBufferUrl: string | null = null;
let cachedBufferPromise: Promise<AudioBuffer | null> | null = null;
const recordedPcmRegistry = new Map<string, Float32Array>();
let playToken = 0;

export function registerRecordedPcm16k(audioUrl: string, pcm16k: Float32Array): void {
  if (!audioUrl || pcm16k.length === 0) return;
  recordedPcmRegistry.set(audioUrl, new Float32Array(pcm16k));
  if (cachedBufferUrl === audioUrl) {
    cachedBufferUrl = null;
    cachedBufferPromise = null;
  }
}

export function unregisterRecordedPcm16k(audioUrl: string): void {
  if (!audioUrl) return;
  recordedPcmRegistry.delete(audioUrl);
  if (cachedBufferUrl === audioUrl) {
    cachedBufferUrl = null;
    cachedBufferPromise = null;
  }
}

function pad3(n: number): string {
  return String(Math.max(1, Math.floor(n))).padStart(3, '0');
}

function clearClipTimer(): void {
  if (currentClipTimer !== null) {
    window.clearInterval(currentClipTimer);
    currentClipTimer = null;
  }
}

const externalAudioStoppers = new Set<() => void>();

export function registerExternalAudioStopper(stopper: () => void): () => void {
  externalAudioStoppers.add(stopper);
  return () => {
    externalAudioStoppers.delete(stopper);
  };
}

export function stopQuranAudio(): void {
  playToken++;
  clearClipTimer();
  for (const stopExternal of externalAudioStoppers) {
    try {
      stopExternal();
    } catch {
      // ignore
    }
  }
  if (currentWebAudioSource) {
    try {
      currentWebAudioSource.onended = null;
      currentWebAudioSource.stop();
      currentWebAudioSource.disconnect();
    } catch {
      // ignore
    }
    currentWebAudioSource = null;
  }
  if (currentWebAudioStopCb) {
    const cb = currentWebAudioStopCb;
    currentWebAudioStopCb = null;
    cb();
  }
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.src = '';
    } catch {
      // ignore
    }
    currentAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function speakArabicFallback(arabicText: string, rate = 0.78): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !arabicText.trim()) {
      resolve();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(arabicText);
      utter.lang = 'ar-SA';
      utter.rate = rate;
      utter.pitch = 1;
      const voices = window.speechSynthesis.getVoices();
      const arabicVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ar'));
      if (arabicVoice) {
        utter.voice = arabicVoice;
      }
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    } catch {
      resolve();
    }
  });
}

function playAudioUrl(url: string, token: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined') {
      resolve(false);
      return;
    }

    const audio = new Audio();
    audio.preload = 'auto';
    audio.src = url;
    currentAudio = audio;

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(loadTimer);
      if (currentAudio === audio && !ok) {
        currentAudio = null;
      }
      resolve(ok);
    };

    const loadTimer = window.setTimeout(() => {
      if (audio.readyState < 2) {
        try {
          audio.pause();
        } catch {
          // ignore
        }
        finish(false);
      }
    }, 5500);

    audio.onended = () => {
      if (currentAudio === audio) currentAudio = null;
      finish(true);
    };
    audio.onerror = () => finish(false);

    audio
      .play()
      .then(() => {
        if (token !== playToken) {
          audio.pause();
          finish(true);
        }
      })
      .catch(() => finish(false));
  });
}

/**
 * Plays authentic Qari word-by-word pronunciation from QuranCDN (001_001_001.mp3),
 * falling back seamlessly to browser Arabic SpeechSynthesis when offline.
 */
export async function playQuranWordAudio(
  surahId: number,
  ayahNumber: number,
  wordIndex1Based: number,
  arabicWordFallback: string,
): Promise<'qari' | 'tts'> {
  stopQuranAudio();
  const token = playToken;
  const url = `https://audio.qurancdn.com/wbw/${pad3(surahId)}_${pad3(ayahNumber)}_${pad3(wordIndex1Based)}.mp3`;

  if (typeof navigator === 'undefined' || navigator.onLine) {
    const ok = await playAudioUrl(url, token);
    if (ok) return 'qari';
  }

  if (token === playToken) {
    await speakArabicFallback(arabicWordFallback);
  }
  return 'tts';
}

/**
 * Plays authentic Sheikh Mishary Alafasy ayah audio from EveryAyah (001001.mp3),
 * falling back to browser Arabic SpeechSynthesis if offline.
 */
export async function playQuranAyahAudio(
  surahId: number,
  ayahNumber: number,
  arabicAyahFallback: string,
): Promise<'qari' | 'tts'> {
  stopQuranAudio();
  const token = playToken;
  const url = `https://everyayah.com/data/Alafasy_128kbps/${pad3(surahId)}${pad3(ayahNumber)}.mp3`;

  if (typeof navigator === 'undefined' || navigator.onLine) {
    const ok = await playAudioUrl(url, token);
    if (ok) return 'qari';
  }

  if (token === playToken) {
    await speakArabicFallback(arabicAyahFallback);
  }
  return 'tts';
}

/**
 * Pronounces a single Arabic word slowly and clearly via Arabic SpeechSynthesis
 * so the student can hear the exact word with zero neighboring-word bleed.
 */
export async function playArabicSpokenWord(arabicText: string, rate = 0.72): Promise<void> {
  stopQuranAudio();
  const token = playToken;
  if (!arabicText.trim()) return;
  if (token === playToken) {
    await speakArabicFallback(arabicText.trim(), rate);
  }
}

/**
 * Encodes 16kHz mono Float32Array PCM into a standard seekable WAV Blob.
 */
export function encodePcm16kToWavBlob(pcm16k: Float32Array): Blob {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcm16k.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < pcm16k.length; i++) {
    const clamped = Math.max(-1, Math.min(1, pcm16k[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

async function getDecodedAudioBuffer(audioUrl: string): Promise<AudioBuffer | null> {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!playbackAudioCtx || playbackAudioCtx.state === 'closed') {
    playbackAudioCtx = new AudioCtx();
  }
  if (playbackAudioCtx.state === 'suspended') {
    await playbackAudioCtx.resume().catch(() => {});
  }

  // Fast, 100% reliable path: build AudioBuffer directly from registered 16kHz PCM without blob fetch
  const registeredPcm = recordedPcmRegistry.get(audioUrl);
  if (registeredPcm && registeredPcm.length > 0) {
    const buf = playbackAudioCtx.createBuffer(1, registeredPcm.length, 16000);
    buf.getChannelData(0).set(registeredPcm);
    return buf;
  }

  if (cachedBufferUrl === audioUrl && cachedBufferPromise) {
    return cachedBufferPromise;
  }

  cachedBufferUrl = audioUrl;
  cachedBufferPromise = fetch(audioUrl)
    .then((resp) => resp.arrayBuffer())
    .then((buf) => playbackAudioCtx!.decodeAudioData(buf))
    .catch(() => null);

  return cachedBufferPromise;
}

/**
 * Plays either the student's full recorded audio (when `allowFullRecording` is true)
 * or a sample-accurate targeted slice [startSec, endSec].
 * Never falls back to 0:00..end when a targeted slice is expected.
 */
export async function playRecordedAudioClip(
  audioUrl: string,
  startSec?: number,
  endSec?: number,
  options?: { exact?: boolean; allowFullRecording?: boolean },
): Promise<boolean> {
  stopQuranAudio();
  const token = playToken;
  if (!audioUrl) return false;

  const hasSlice =
    typeof startSec === 'number' &&
    typeof endSec === 'number' &&
    Number.isFinite(startSec) &&
    Number.isFinite(endSec) &&
    startSec >= 0 &&
    endSec > startSec;

  if (!hasSlice && !options?.allowFullRecording) {
    return false;
  }

  const isExact = options?.exact ?? hasSlice;
  const padBefore = isExact ? 0.04 : 0.05;
  const padAfter = isExact ? 0.06 : 0.08;

  const targetStart = hasSlice ? Math.max(0, startSec - padBefore) : 0;
  const targetEnd = hasSlice ? Math.max(targetStart + 0.14, endSec + padAfter) : Infinity;

  // Primary path: Sample-accurate Web Audio API slice playback
  const decoded = await getDecodedAudioBuffer(audioUrl);
  if (token !== playToken) return true;

  if (decoded && playbackAudioCtx) {
    const ctx = playbackAudioCtx;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    if (hasSlice && targetStart >= decoded.duration - 0.02) {
      return false;
    }
    const safeOffset = Math.max(0, Math.min(Math.max(0, decoded.duration - 0.05), targetStart));
    const safeEnd = Number.isFinite(targetEnd)
      ? Math.min(decoded.duration, targetEnd)
      : decoded.duration;
    const duration = Math.max(0.08, safeEnd - safeOffset);

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        currentWebAudioStopCb = null;
        if (currentWebAudioSource === source) {
          currentWebAudioSource = null;
        }
        try {
          source.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }
        resolve(ok);
      };

      const source = ctx.createBufferSource();
      source.buffer = decoded;
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      const fadeIn = Math.min(0.008, duration * 0.12);
      const fadeOut = Math.min(0.015, duration * 0.16);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(1.0, now + fadeIn);
      gain.gain.setValueAtTime(1.0, now + Math.max(fadeIn, duration - fadeOut));
      gain.gain.linearRampToValueAtTime(0.001, now + duration);

      source.connect(gain);
      gain.connect(ctx.destination);

      currentWebAudioSource = source;
      currentWebAudioStopCb = () => done(true);
      source.onended = () => done(true);

      try {
        source.start(now, safeOffset, duration);
      } catch {
        done(false);
      }
    });
  }

  // Fallback path: HTMLAudioElement if Web Audio decode isn't available
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined') {
      resolve(false);
      return;
    }

    const audio = new Audio();
    audio.preload = 'auto';
    audio.src = audioUrl;
    currentAudio = audio;

    let settled = false;
    let startedPlayback = false;
    let seekDone = !hasSlice || targetStart <= 0.02;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearClipTimer();
      window.clearTimeout(safetyTimeout);
      if (currentAudio === audio) {
        try {
          audio.pause();
        } catch {
          // ignore
        }
        currentAudio = null;
      }
      resolve(ok);
    };

    const maxClipMs = hasSlice
      ? Math.max(800, Math.min(300000, Math.round((targetEnd - targetStart + 1.5) * 1000)))
      : 300000;
    const safetyTimeout = window.setTimeout(() => finish(true), maxClipMs);

    const applySeek = () => {
      if (!hasSlice || targetStart <= 0.02) return;
      if (Number.isFinite(audio.duration) && targetStart >= audio.duration) return;
      try {
        audio.currentTime = targetStart;
      } catch {
        // ignore
      }
    };

    audio.onseeked = () => {
      seekDone = true;
      audio.muted = false;
    };

    const beginPlay = () => {
      if (startedPlayback || settled || token !== playToken) return;
      startedPlayback = true;
      if (hasSlice && targetStart > 0.02) {
        audio.muted = true;
        applySeek();
      }

      if (hasSlice) {
        currentClipTimer = window.setInterval(() => {
          if (token !== playToken || settled) {
            finish(true);
            return;
          }
          if (seekDone && audio.currentTime >= targetEnd) {
            finish(true);
          }
        }, 15);
      }

      audio
        .play()
        .then(() => {
          if (token !== playToken || settled) {
            finish(true);
            return;
          }
          if (hasSlice && targetStart > 0.02 && Math.abs(audio.currentTime - targetStart) > 0.15) {
            applySeek();
          } else {
            seekDone = true;
            audio.muted = false;
          }
        })
        .catch(() => finish(false));
    };

    audio.onloadedmetadata = beginPlay;
    audio.oncanplay = beginPlay;
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);

    if (audio.readyState >= 1) {
      beginPlay();
    }
  });
}


