export type RecitationEngineMode = 'fast' | 'quran-ai';

export type QuranAiModelStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface QuranAiProgress {
  progress: number;
  status: string;
}

const ENGINE_MODE_KEY = 'hifz_ustad_engine_mode_v1';
const QURAN_AI_CACHED_KEY = 'hifz_ustad_quran_ai_cached_v1';
const LEGACY_WHISPER_CACHED_KEY = 'hifz_ustad_whisper_cached_v1';

type QuranAiStatusListener = (
  status: QuranAiModelStatus,
  progress: QuranAiProgress,
  error?: string,
) => void;

let asrWorker: Worker | null = null;
let currentStatus: QuranAiModelStatus = 'idle';
let currentProgress: QuranAiProgress = { progress: 0, status: 'idle' };
let currentError = '';
let loadPromise: Promise<void> | null = null;

const statusListeners = new Set<QuranAiStatusListener>();
const pendingRequests = new Map<
  string,
  { resolve: (text: string) => void; reject: (err: Error) => void }
>();

function notifyListeners() {
  for (const listener of statusListeners) {
    listener(currentStatus, currentProgress, currentError || undefined);
  }
}

export function getSavedEngineMode(): RecitationEngineMode {
  try {
    const val = localStorage.getItem(ENGINE_MODE_KEY);
    if (val === 'quran-ai' || val === 'fast') {
      return val;
    }
    return 'fast';
  } catch {
    return 'fast';
  }
}

export function saveEngineMode(mode: RecitationEngineMode): void {
  try {
    localStorage.setItem(ENGINE_MODE_KEY, mode);
  } catch {
    // ignore storage quota errors
  }
}

export function wasQuranAiPreviouslyCached(): boolean {
  try {
    return (
      localStorage.getItem(QURAN_AI_CACHED_KEY) === 'true' ||
      localStorage.getItem(LEGACY_WHISPER_CACHED_KEY) === 'true'
    );
  } catch {
    return false;
  }
}

export function getQuranAiState(): {
  status: QuranAiModelStatus;
  progress: QuranAiProgress;
  error: string;
} {
  return {
    status: currentStatus,
    progress: currentProgress,
    error: currentError,
  };
}

export function subscribeQuranAiStatus(listener: QuranAiStatusListener): () => void {
  statusListeners.add(listener);
  listener(currentStatus, currentProgress, currentError || undefined);
  return () => {
    statusListeners.delete(listener);
  };
}

function ensureAsrWorker(): Worker {
  if (asrWorker) return asrWorker;

  const worker = new Worker(new URL('../workers/quranAsrWorker.ts', import.meta.url), {
    type: 'module',
  });

  worker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as {
      type?: string;
      progress?: number;
      status?: string;
      id?: string;
      text?: string;
      message?: string;
    };

    if (data.type === 'progress') {
      const pct = typeof data.progress === 'number' ? data.progress : currentProgress.progress;
      if (currentStatus !== 'ready' || pct < 100) {
        currentStatus = 'loading';
      }
      currentProgress = {
        progress: pct,
        status: data.status ?? currentProgress.status,
      };
      notifyListeners();
      return;
    }

    if (data.type === 'ready') {
      currentStatus = 'ready';
      currentProgress = { progress: 100, status: 'ready' };
      currentError = '';
      try {
        localStorage.setItem(QURAN_AI_CACHED_KEY, 'true');
      } catch {
        // ignore storage write failures
      }
      notifyListeners();
      return;
    }

    if (data.type === 'result') {
      if (data.id && pendingRequests.has(data.id)) {
        const entry = pendingRequests.get(data.id)!;
        pendingRequests.delete(data.id);
        entry.resolve(data.text ?? '');
      }
      return;
    }

    if (data.type === 'error') {
      const errMsg =
        data.message ||
        'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।';

      if (data.id && pendingRequests.has(data.id)) {
        const entry = pendingRequests.get(data.id)!;
        pendingRequests.delete(data.id);
        entry.reject(new Error(errMsg));
        return;
      }

      currentStatus = 'error';
      currentError = errMsg;
      loadPromise = null;
      notifyListeners();
    }
  });

  worker.addEventListener('error', () => {
    currentStatus = 'error';
    currentError =
      'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।';
    loadPromise = null;
    for (const [id, entry] of pendingRequests.entries()) {
      pendingRequests.delete(id);
      entry.reject(new Error(currentError));
    }
    notifyListeners();
  });

  asrWorker = worker;
  return worker;
}

export function loadQuranAiModel(): Promise<void> {
  if (currentStatus === 'ready') {
    return Promise.resolve();
  }
  if (loadPromise) {
    return loadPromise;
  }

  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    void navigator.storage.persist().catch(() => {});
  }

  currentStatus = 'loading';
  currentError = '';
  currentProgress = { progress: wasQuranAiPreviouslyCached() ? 10 : 1, status: 'initiating' };
  notifyListeners();

  loadPromise = new Promise<void>((resolve, reject) => {
    const worker = ensureAsrWorker();
    const handleOnce = (event: MessageEvent) => {
      const data = event.data as { type?: string; id?: string; message?: string };
      if (data.type === 'ready') {
        worker.removeEventListener('message', handleOnce);
        resolve();
      } else if (data.type === 'error' && !data.id) {
        worker.removeEventListener('message', handleOnce);
        loadPromise = null;
        reject(
          new Error(
            data.message ||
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

export async function transcribeWithQuranAiWorker(audio16k: Float32Array): Promise<string> {
  if (audio16k.length < 1600) return '';
  await loadQuranAiModel();

  const worker = ensureAsrWorker();
  const id = `qai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const copy = new Float32Array(audio16k);

  return new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      if (pendingRequests.has(id)) {
        pendingRequests.delete(id);
        reject(
          new Error(
            'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
          ),
        );
      }
    }, 90000);

    pendingRequests.set(id, {
      resolve: (text) => {
        window.clearTimeout(timer);
        resolve(text);
      },
      reject: (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    });

    worker.postMessage({ type: 'transcribe', id, audio: copy }, [copy.buffer]);
  });
}
