interface Env {
  GROQ_API_KEY?: string;
  WIT_AI_TOKEN?: string;
  AI?: {
    run: (model: string, input: Record<string, unknown>) => Promise<{ text?: string }>;
  };
}

interface PagesContext {
  request: Request;
  env: Env;
}

const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB hard cap
const MAX_REQUEST_CONTENT_LENGTH = MAX_AUDIO_BYTES + 256 * 1024; // allow small multipart overhead
const MIN_AUDIO_BYTES = 100;
const WIT_MAX_AUDIO_BYTES = 660_000; // ~20 seconds of 16kHz 16-bit mono WAV
const CF_WHISPER_LEGACY_MAX_BYTES = 1_000_000;
const UPSTREAM_TIMEOUT_MS = 12_000;

const ALLOWED_EXACT_ORIGINS = new Set<string>([
  'https://hifz.deenora.app',
  'https://hifz-ustad.pages.dev',
]);

const PAGES_PREVIEW_HOST_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.hifz-ustad\.pages\.dev$/i;

function isAllowedOrigin(originHeader: string | null): boolean {
  if (!originHeader) return true;
  const trimmed = originHeader.trim();
  if (!trimmed) return true;
  if (ALLOWED_EXACT_ORIGINS.has(trimmed)) return true;

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      PAGES_PREVIEW_HOST_RE.test(parsed.hostname) &&
      !parsed.port
    ) {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

function jsonResponse(
  payload: Record<string, unknown>,
  status: number,
  allowedOrigin?: string | null,
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
    headers['Vary'] = 'Origin';
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    let chunk = '';
    for (let j = 0; j < slice.length; j++) {
      chunk += String.fromCharCode(slice[j]);
    }
    parts.push(chunk);
  }
  return btoa(parts.join(''));
}

/**
 * Safely extracts the final transcribed text from Wit.ai's chunked /
 * newline-delimited / concatenated JSON stream response.
 */
export function parseWitSpeechResponse(rawBody: string): string {
  const trimmed = rawBody.trim();
  if (!trimmed) return '';

  // Fast path: single JSON object
  try {
    const single = JSON.parse(trimmed) as { text?: unknown };
    if (single && typeof single === 'object' && typeof single.text === 'string') {
      return single.text.trim();
    }
  } catch {
    // Fall through to multi-object stream parser
  }

  let lastFinalText = '';
  let lastNonEmptyText = '';

  let depth = 0;
  let inString = false;
  let escaped = false;
  let objectStart = -1;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) {
        objectStart = i;
      }
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && objectStart !== -1) {
          const slice = trimmed.slice(objectStart, i + 1);
          objectStart = -1;
          try {
            const parsed = JSON.parse(slice) as {
              text?: unknown;
              is_final?: unknown;
            };
            if (parsed && typeof parsed === 'object' && typeof parsed.text === 'string') {
              const candidate = parsed.text.trim();
              if (candidate) {
                lastNonEmptyText = candidate;
                if (parsed.is_final === true) {
                  lastFinalText = candidate;
                }
              }
            }
          } catch {
            // Skip malformed chunk cleanly
          }
        }
      }
    }
  }

  return lastFinalText || lastNonEmptyText;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeWithGroq(
  audioBytes: Uint8Array,
  apiKey: string,
): Promise<string | null> {
  try {
    const form = new FormData();
    const audioBlob = new Blob([new Uint8Array(audioBytes)], { type: 'audio/wav' });
    form.append('file', audioBlob, 'recitation.wav');
    form.append('model', 'whisper-large-v3-turbo');
    form.append('language', 'ar');
    form.append('temperature', '0');
    form.append('response_format', 'json');
    // CRITICAL: Never send expected Quran ayah text as a `prompt` so genuine Hifz mistakes are never auto-corrected.

    const res = await fetchWithTimeout('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
    });

    if (!res.ok) {
      return null;
    }

    const data = (await res.json()) as { text?: unknown };
    const text = typeof data?.text === 'string' ? data.text.trim() : '';
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

async function transcribeWithWit(
  audioBytes: Uint8Array,
  token: string,
): Promise<string | null> {
  if (audioBytes.byteLength > WIT_MAX_AUDIO_BYTES) {
    return null;
  }

  try {
    const res = await fetchWithTimeout('https://api.wit.ai/speech?v=20240304', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'audio/wav',
        Accept: 'application/json',
      },
      body: new Uint8Array(audioBytes),
    });

    if (!res.ok) {
      return null;
    }

    const rawBody = await res.text();
    const text = parseWitSpeechResponse(rawBody);
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

async function transcribeWithCloudflareAi(
  audioBytes: Uint8Array,
  ai: NonNullable<Env['AI']>,
): Promise<string | null> {
  const base64Audio = uint8ArrayToBase64(audioBytes);

  try {
    const turboResult = await ai.run('@cf/openai/whisper-large-v3-turbo', {
      audio: base64Audio,
      language: 'ar',
      task: 'transcribe',
    });
    const text = typeof turboResult?.text === 'string' ? turboResult.text.trim() : '';
    if (text.length > 0) {
      return text;
    }
  } catch {
    // Fall through to @cf/openai/whisper
  }

  if (audioBytes.byteLength <= CF_WHISPER_LEGACY_MAX_BYTES) {
    try {
      const legacyResult = await ai.run('@cf/openai/whisper', {
        audio: Array.from(audioBytes),
        language: 'ar',
      });
      const text = typeof legacyResult?.text === 'string' ? legacyResult.text.trim() : '';
      if (text.length > 0) {
        return text;
      }
    } catch {
      return null;
    }
  }

  return null;
}

async function extractAudioBytes(
  request: Request,
): Promise<{ bytes?: Uint8Array; errorStatus?: number; errorCode?: string }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_CONTENT_LENGTH) {
      return { errorStatus: 413, errorCode: 'PAYLOAD_TOO_LARGE' };
    }
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase();

  let audioBytes: Uint8Array | null = null;

  if (contentType.includes('multipart/form-data')) {
    try {
      const formData = await request.formData();
      const audioField = formData.get('audio');
      if (!audioField || typeof audioField === 'string') {
        return { errorStatus: 400, errorCode: 'MISSING_AUDIO_FIELD' };
      }
      if (audioField.size > MAX_AUDIO_BYTES) {
        return { errorStatus: 413, errorCode: 'PAYLOAD_TOO_LARGE' };
      }
      audioBytes = new Uint8Array(await audioField.arrayBuffer());
    } catch {
      return { errorStatus: 400, errorCode: 'INVALID_MULTIPART_BODY' };
    }
  } else if (contentType.includes('audio/wav') || contentType.includes('audio/wave') || contentType.includes('audio/x-wav')) {
    try {
      const buf = await request.arrayBuffer();
      if (buf.byteLength > MAX_AUDIO_BYTES) {
        return { errorStatus: 413, errorCode: 'PAYLOAD_TOO_LARGE' };
      }
      audioBytes = new Uint8Array(buf);
    } catch {
      return { errorStatus: 400, errorCode: 'INVALID_AUDIO_BODY' };
    }
  } else {
    return { errorStatus: 415, errorCode: 'UNSUPPORTED_MEDIA_TYPE' };
  }

  if (!audioBytes || audioBytes.byteLength < MIN_AUDIO_BYTES) {
    return { errorStatus: 400, errorCode: 'AUDIO_TOO_SHORT' };
  }

  if (audioBytes.byteLength > MAX_AUDIO_BYTES) {
    return { errorStatus: 413, errorCode: 'PAYLOAD_TOO_LARGE' };
  }

  return { bytes: audioBytes };
}

export async function onRequestOptions(context: PagesContext): Promise<Response> {
  const origin = context.request.headers.get('Origin');
  if (!isAllowedOrigin(origin)) {
    return jsonResponse({ error: 'FORBIDDEN_ORIGIN' }, 403);
  }
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return new Response(null, { status: 204, headers });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const { request, env } = context;

  // 1. Origin check to block unauthorized cross-site quota abuse
  const origin = request.headers.get('Origin');
  if (!isAllowedOrigin(origin)) {
    return jsonResponse({ error: 'FORBIDDEN_ORIGIN' }, 403);
  }

  // 2. Parse & size-validate uploaded audio (<= 5 MB)
  const extracted = await extractAudioBytes(request);
  if (!extracted.bytes) {
    return jsonResponse(
      { error: extracted.errorCode || 'INVALID_REQUEST' },
      extracted.errorStatus || 400,
      origin,
    );
  }
  const audioBytes = extracted.bytes;

  // 3. Tier 1 — Meta Wit.ai (Arabic acoustic STT, <= 20s / <= 660 KB; does not auto-fill skipped Quran words)
  const witToken = env.WIT_AI_TOKEN?.trim();
  if (witToken && audioBytes.byteLength <= WIT_MAX_AUDIO_BYTES) {
    const witText = await transcribeWithWit(audioBytes, witToken);
    if (witText) {
      return jsonResponse({ text: witText, provider: 'wit' }, 200, origin);
    }
  }

  // 4. Tier 2 — Groq (whisper-large-v3-turbo)
  const groqKey = env.GROQ_API_KEY?.trim();
  if (groqKey) {
    const groqText = await transcribeWithGroq(audioBytes, groqKey);
    if (groqText) {
      return jsonResponse({ text: groqText, provider: 'groq' }, 200, origin);
    }
  }

  // 5. Tier 3 — Cloudflare Workers AI
  if (env.AI && typeof env.AI.run === 'function') {
    const cfText = await transcribeWithCloudflareAi(audioBytes, env.AI);
    if (cfText) {
      return jsonResponse({ text: cfText, provider: 'cloudflare-ai' }, 200, origin);
    }
  }

  // 6. All cloud tiers unavailable -> signal frontend for local fallback
  return jsonResponse({ fallback: true, error: 'CLOUD_UNAVAILABLE' }, 503, origin);
}
