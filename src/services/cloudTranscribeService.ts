export interface CloudTranscribeResult {
  text: string;
  provider?: string;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MIN_UPLOAD_BYTES = 100;

/**
 * Uploads a compact 16kHz mono WAV Blob to the server-side /api/transcribe
 * endpoint (which runs the 3-tier cloud fallback chain while keeping all API
 * keys hidden on the server). Returns null cleanly on offline, timeout, 404,
 * 503, or empty text so the caller can seamlessly fall back to Tier 4.
 */
export async function transcribeViaCloudApi(
  wavBlob: Blob,
  timeoutMs = 15_000,
): Promise<CloudTranscribeResult | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  if (!wavBlob || wavBlob.size < MIN_UPLOAD_BYTES || wavBlob.size > MAX_UPLOAD_BYTES) {
    return null;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const formData = new FormData();
    formData.append('audio', wavBlob, 'recitation.wav');

    const response = await fetch('/api/transcribe', {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return null;
    }

    const payload = (await response.json()) as {
      text?: unknown;
      provider?: unknown;
    };
    const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
    if (!text) {
      return null;
    }

    return {
      text,
      provider: typeof payload?.provider === 'string' ? payload.provider : undefined,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
