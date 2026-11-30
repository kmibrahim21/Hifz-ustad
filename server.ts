import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { evaluateRecitationDeterministic } from './src/utils/arabicAlign.ts';
import type { QuranAyah } from './src/types/hifz.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '18mb' }));

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
  });
});

// Serve authentic Uthmani Quran surahs directly from verified quran-json package
app.get('/api/quran/surah/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 114) {
    res.status(400).json({ error: 'সঠিক সূরা নম্বর (১–১১৪) নির্বাচন করুন।' });
    return;
  }

  try {
    const chapterPath = path.resolve(
      __dirname,
      'node_modules',
      'quran-json',
      'dist',
      'chapters',
      `${id}.json`,
    );

    if (!fs.existsSync(chapterPath)) {
      res.status(404).json({ error: 'যাচাই করা যায়নি' });
      return;
    }

    const raw = JSON.parse(fs.readFileSync(chapterPath, 'utf-8')) as {
      id: number;
      name: string;
      total_verses: number;
      verses: Array<{ id: number; text: string }>;
    };

    if (!raw || !Array.isArray(raw.verses) || raw.verses.length === 0) {
      res.status(500).json({ error: 'যাচাই করা যায়নি' });
      return;
    }

    res.json({
      id: raw.id,
      nameArabic: raw.name,
      totalVerses: raw.total_verses,
      verses: raw.verses.map((v) => ({
        number: v.id,
        text: v.text,
      })),
    });
  } catch (err) {
    console.error('Error loading Quran surah:', err);
    res.status(500).json({ error: 'যাচাই করা যায়নি' });
  }
});

interface EvaluateRequestBody {
  audioBase64?: string;
  mimeType?: string;
  browserTranscript?: string;
  targetAyahs?: QuranAyah[];
  surahNameBn?: string;
}

const TRANSCRIBE_PROMPT =
  'Transcribe this Arabic Quran recitation faithfully word-for-word in Arabic script. ' +
  'CRITICAL: Transcribe ONLY what the speaker actually pronounced. Do NOT auto-correct ' +
  'mistakes, do NOT fill in skipped words from memory, and preserve any repeated words. ' +
  'Output only the Arabic transcription text without commentary. If no speech is audible, output an empty string.';

app.post('/api/recite/evaluate', async (req, res) => {
  try {
    const body = req.body as EvaluateRequestBody;
    const targetAyahs = Array.isArray(body.targetAyahs) ? body.targetAyahs : [];
    const browserTranscript =
      typeof body.browserTranscript === 'string' ? body.browserTranscript.trim() : '';

    if (targetAyahs.length === 0) {
      res.status(400).json({ error: 'কোনো আয়াত নির্বাচন করা হয়নি।' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      if (browserTranscript) {
        res.json(evaluateRecitationDeterministic(targetAyahs, browserTranscript, 'offline'));
        return;
      }
      res.status(503).json({
        error: 'এআই সার্ভার সংযোগ পাওয়া যায়নি। অফলাইন যাচাই ব্যবহার করুন।',
        code: 'NO_API_KEY',
      });
      return;
    }

    let transcribedArabic = browserTranscript;
    let source: 'gemini' | 'offline' = 'gemini';

    // Step 1: Transcribe recorded Arabic audio faithfully with gemini-3.5-transcribe
    if (body.audioBase64 && typeof body.audioBase64 === 'string' && body.audioBase64.length > 100) {
      const safeMime =
        typeof body.mimeType === 'string' && body.mimeType.startsWith('audio/')
          ? body.mimeType.split(';')[0]
          : 'audio/webm';

      const audioPart = {
        inlineData: {
          mimeType: safeMime,
          data: body.audioBase64,
        },
      };

      let lastTranscribeError: unknown = null;
      let geminiText = '';

      try {
        const transcribeResp = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [audioPart, { text: TRANSCRIBE_PROMPT }],
          },
        });
        geminiText = (transcribeResp.text ?? '').trim();
      } catch (err1) {
        lastTranscribeError = err1;
        if (!isQuotaError(err1)) {
          try {
            const fallbackResp = await ai.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents: {
                parts: [audioPart, { text: TRANSCRIBE_PROMPT }],
              },
            });
            geminiText = (fallbackResp.text ?? '').trim();
            lastTranscribeError = null;
          } catch (err2) {
            lastTranscribeError = err2;
          }
        }
      }

      if (geminiText.length > 0) {
        transcribedArabic = geminiText;
        source = 'gemini';
      } else if (lastTranscribeError && !transcribedArabic) {
        if (isQuotaError(lastTranscribeError)) {
          res.status(429).json({
            error:
              'আজকের ফ্রি এআই অডিও সীমা শেষ হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন অথবা নিচের আরবি লিখে যাচাই বিকল্প ব্যবহার করুন।',
          });
          return;
        }
        const message =
          lastTranscribeError instanceof Error
            ? lastTranscribeError.message
            : String(lastTranscribeError);
        res.status(502).json({
          error: 'অডিও শুনতে সমস্যা হয়েছে। অনুগ্রহ করে আবার স্পষ্ট কণ্ঠে তিলাওয়াত করুন।',
          details: message,
        });
        return;
      } else if (lastTranscribeError && transcribedArabic) {
        // Gracefully use browser speech recognition transcript if Gemini audio quota is hit
        source = 'offline';
      }
    }

    if (!transcribedArabic) {
      res.status(422).json({
        error: 'কোনো তিলাওয়াত শোনা যায়নি। মাইকের কাছে স্পষ্ট কণ্ঠে আবার পড়ুন।',
      });
      return;
    }

    // Step 2: Deterministic word-by-word alignment, line-by-line Bangla feedback, and Uthmani Tajweed hints
    const evaluation = evaluateRecitationDeterministic(targetAyahs, transcribedArabic, source);
    res.json(evaluation);
  } catch (err) {
    console.error('Recitation evaluation error:', err);
    res.status(500).json({
      error: 'তিলাওয়াত যাচাই করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
    });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Hifz Ustad server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
