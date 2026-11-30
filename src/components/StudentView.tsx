import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Calendar,
  Eye,
  EyeOff,
  Flame,
  Keyboard,
  Loader2,
  Mic,
  Square,
} from 'lucide-react';
import {
  ALL_JUZ,
  ALL_SURAHS,
  getJuzForSurahAyah,
  getJuzMeta,
  getSurahMeta,
} from '../data/quranMeta';
import { fetchVerifiedSurah } from '../services/quranService';
import type {
  QuranAyah,
  QuranSurahData,
  RecitationEvaluation,
  SabakRecord,
  SabakType,
  Student,
} from '../types/hifz';
import {
  buildAcousticAnalysis,
  evaluateRecitationDeterministic,
  splitArabicWords,
} from '../utils/arabicAlign';
import {
  calculateStreak,
  calculateWeeklyActiveDays,
  formatBnDate,
  getLocalDateKey,
  SABAK_TYPE_LABELS,
  toArabicDigits,
  toBnDigits,
} from '../utils/bangla';
import { RecitationResultCard } from './RecitationResultCard';

const BISMILLAH_UTHMANI = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onaudiostart?: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export interface PracticePreset {
  studentId: string;
  surahId: number;
  ayahFrom: number;
  ayahTo: number;
  sabakType?: SabakType;
}

interface StudentViewProps {
  students: Student[];
  activeStudentId: string;
  onSelectStudent: (id: string) => void;
  records: SabakRecord[];
  onSaveRecord: (record: SabakRecord) => void;
  practicePreset: PracticePreset | null;
  onConsumePreset: () => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function StudentView({
  students,
  activeStudentId,
  onSelectStudent,
  records,
  onSaveRecord,
  practicePreset,
  onConsumePreset,
}: StudentViewProps) {
  const [sabakType, setSabakType] = useState<SabakType>('sabak');
  const [selectedPara, setSelectedPara] = useState<number>(29);
  const [selectedSurahId, setSelectedSurahId] = useState<number>(67); // সূরা মুলক
  const [ayahFrom, setAyahFrom] = useState<number>(1);
  const [ayahTo, setAyahTo] = useState<number>(5);

  const [surahData, setSurahData] = useState<QuranSurahData | null>(null);
  const [loadingSurah, setLoadingSurah] = useState<boolean>(true);
  const [surahError, setSurahError] = useState<boolean>(false);
  const [hideTextForHifz, setHideTextForHifz] = useState<boolean>(false);

  // Recitation state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [evaluation, setEvaluation] = useState<RecitationEvaluation | null>(null);
  const [submitted, setSubmitted] = useState<boolean>(false);

  // Optional fallback text input if mic is blocked/unavailable on a device
  const [showManualInput, setShowManualInput] = useState<boolean>(false);
  const [manualArabicText, setManualArabicText] = useState<string>('');

  const [voiceLevel, setVoiceLevel] = useState<number>(0);
  const [isWebAudioActive, setIsWebAudioActive] = useState<boolean>(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptRef = useRef<string>('');
  const manualStopRef = useRef<boolean>(false);
  const timerRef = useRef<number | null>(null);

  // Speech diagnostics & fallback refs
  const speechErrorRef = useRef<string | null>(null);
  const hadSpeechResultRef = useRef<boolean>(false);
  const hadVoiceActivityRef = useRef<boolean>(false);
  const restartSpeechRef = useRef<(() => void) | null>(null);

  // Web Audio API acoustic measurement refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSampleTimerRef = useRef<number | null>(null);
  const webAudioDelayTimerRef = useRef<number | null>(null);
  const webAudioStartingRef = useRef<boolean>(false);
  const acousticStreamRef = useRef<MediaStream | null>(null);
  const disableConcurrentAudioRef = useRef<boolean>(false);
  const recordingStartMsRef = useRef<number>(0);
  const activeVoiceMsRef = useRef<number>(0);
  const currentStretchMsRef = useRef<number>(0);
  const gapDipMsRef = useRef<number>(0);
  const longestStretchMsRef = useRef<number>(0);
  const usedWebAudioRef = useRef<boolean>(false);

  const activeStudent = useMemo(
    () => students.find((s) => s.id === activeStudentId) ?? students[0],
    [students, activeStudentId],
  );

  const surahMeta = useMemo(() => getSurahMeta(selectedSurahId), [selectedSurahId]);

  // Apply practice preset triggered from Teacher Mode weak ayahs list
  useEffect(() => {
    if (!practicePreset) return;
    onSelectStudent(practicePreset.studentId);
    setSelectedSurahId(practicePreset.surahId);
    setAyahFrom(practicePreset.ayahFrom);
    setAyahTo(practicePreset.ayahTo);
    setSelectedPara(getJuzForSurahAyah(practicePreset.surahId, practicePreset.ayahFrom));
    if (practicePreset.sabakType) setSabakType(practicePreset.sabakType);
    setEvaluation(null);
    setSubmitted(false);
    setErrorMsg('');
    onConsumePreset();
  }, [practicePreset, onSelectStudent, onConsumePreset]);

  // Load verified Uthmani text whenever selected Surah changes
  useEffect(() => {
    let cancelled = false;
    setLoadingSurah(true);
    setSurahError(false);

    fetchVerifiedSurah(selectedSurahId).then((data) => {
      if (cancelled) return;
      if (data && data.verses.length > 0) {
        setSurahData(data);
        setSurahError(false);
      } else {
        setSurahData(null);
        setSurahError(true);
      }
      setLoadingSurah(false);
    });

    return () => {
      cancelled = true;
    };
  }, [selectedSurahId]);

  const stopWebAudioMonitor = () => {
    if (webAudioDelayTimerRef.current) {
      window.clearTimeout(webAudioDelayTimerRef.current);
      webAudioDelayTimerRef.current = null;
    }
    webAudioStartingRef.current = false;
    if (audioSampleTimerRef.current) {
      window.clearInterval(audioSampleTimerRef.current);
      audioSampleTimerRef.current = null;
    }
    if (acousticStreamRef.current) {
      acousticStreamRef.current.getTracks().forEach((t) => t.stop());
      acousticStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setIsWebAudioActive(false);
    setVoiceLevel(0);
  };

  const startWebAudioMonitor = async (existingStream?: MediaStream) => {
    if (disableConcurrentAudioRef.current && !existingStream) return;
    if (manualStopRef.current && !existingStream) return;
    if (audioSampleTimerRef.current || webAudioStartingRef.current) return;
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      let stream = existingStream;
      if (!stream) {
        if (!navigator.mediaDevices?.getUserMedia) return;
        webAudioStartingRef.current = true;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        webAudioStartingRef.current = false;

        if (manualStopRef.current || disableConcurrentAudioRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        acousticStreamRef.current = stream;
      }

      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      usedWebAudioRef.current = true;
      setIsWebAudioActive(true);

      const data = new Uint8Array(analyser.fftSize);
      const SAMPLE_MS = 50;
      const VOICE_RMS_THRESHOLD = 0.018;

      audioSampleTimerRef.current = window.setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const centered = (data[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / data.length);
        const pct = Math.min(100, Math.round(rms * 420));
        setVoiceLevel(pct);

        if (rms >= VOICE_RMS_THRESHOLD) {
          hadVoiceActivityRef.current = true;
          activeVoiceMsRef.current += SAMPLE_MS;
          currentStretchMsRef.current += SAMPLE_MS;
          gapDipMsRef.current = 0;
          if (currentStretchMsRef.current > longestStretchMsRef.current) {
            longestStretchMsRef.current = currentStretchMsRef.current;
          }

          // If mic hears clear speech for >=1.2s alongside SpeechRecognition yet 0 words arrived,
          // release concurrent getUserMedia so SpeechRecognition gets exclusive OS mic access.
          if (
            !existingStream &&
            !hadSpeechResultRef.current &&
            activeVoiceMsRef.current >= 1200 &&
            recognitionRef.current &&
            !manualStopRef.current
          ) {
            disableConcurrentAudioRef.current = true;
            usedWebAudioRef.current = false;
            stopWebAudioMonitor();
            try {
              recognitionRef.current.stop();
            } catch {
              restartSpeechRef.current?.();
            }
          }
        } else {
          // Allow <= 100ms micro-dip so continuous Madd isn't split by consonant transition
          gapDipMsRef.current += SAMPLE_MS;
          if (gapDipMsRef.current > 100) {
            currentStretchMsRef.current = 0;
          }
        }
      }, SAMPLE_MS);
    } catch {
      // Optional enhancement: never block SpeechRecognition if Web Audio fails
      stopWebAudioMonitor();
    }
  };

  // Cleanup audio stream on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      stopWebAudioMonitor();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const displayedAyahs: QuranAyah[] = useMemo(() => {
    if (!surahData) return [];
    const safeFrom = Math.max(1, Math.min(ayahFrom, surahMeta.totalVerses));
    const safeTo = Math.max(safeFrom, Math.min(ayahTo, surahMeta.totalVerses));
    return surahData.verses.filter((v) => v.number >= safeFrom && v.number <= safeTo);
  }, [surahData, ayahFrom, ayahTo, surahMeta.totalVerses]);

  const handleParaChange = (paraNum: number) => {
    setSelectedPara(paraNum);
    const juz = getJuzMeta(paraNum);
    setSelectedSurahId(juz.startSurah);
    const firstSurah = getSurahMeta(juz.startSurah);
    const startAyah = juz.startAyah;
    const endAyah = Math.min(startAyah + 4, firstSurah.totalVerses);
    setAyahFrom(startAyah);
    setAyahTo(endAyah);
    setEvaluation(null);
    setSubmitted(false);
  };

  const handleSurahChange = (surahId: number) => {
    setSelectedSurahId(surahId);
    const meta = getSurahMeta(surahId);
    setAyahFrom(1);
    setAyahTo(Math.min(5, meta.totalVerses));
    setSelectedPara(getJuzForSurahAyah(surahId, 1));
    setEvaluation(null);
    setSubmitted(false);
  };

  const handleAyahFromChange = (val: number) => {
    const nextFrom = Math.max(1, Math.min(val, surahMeta.totalVerses));
    setAyahFrom(nextFrom);
    if (ayahTo < nextFrom) setAyahTo(nextFrom);
    setSelectedPara(getJuzForSurahAyah(selectedSurahId, nextFrom));
    setEvaluation(null);
    setSubmitted(false);
  };

  const handleAyahToChange = (val: number) => {
    const nextTo = Math.max(ayahFrom, Math.min(val, surahMeta.totalVerses));
    setAyahTo(nextTo);
    setEvaluation(null);
    setSubmitted(false);
  };

  const runEvaluation = async (audioBlob: Blob | null, browserTranscript: string) => {
    if (displayedAyahs.length === 0) {
      setErrorMsg('আয়াত যাচাই করা যায়নি।');
      return;
    }

    setIsEvaluating(true);
    setErrorMsg('');

    try {
      const cleanTranscript = browserTranscript.trim();
      const durationSec =
        recordingStartMsRef.current > 0
          ? Math.max(1, (Date.now() - recordingStartMsRef.current) / 1000)
          : Math.max(1, recordingSeconds);

      // Primary 100% free, unlimited, API-key-free evaluation whenever SpeechRecognition or text captured Arabic words
      if (cleanTranscript.length > 0) {
        const result = evaluateRecitationDeterministic(
          displayedAyahs,
          cleanTranscript,
          'offline',
        );
        if (recordingStartMsRef.current > 0) {
          result.acoustic = buildAcousticAnalysis({
            durationSeconds: durationSec,
            activeVoiceSeconds: activeVoiceMsRef.current / 1000,
            longestStretchSeconds: longestStretchMsRef.current / 1000,
            usedWebAudio: usedWebAudioRef.current,
            spokenWordCount: splitArabicWords(cleanTranscript).length,
            targetAyahs: displayedAyahs,
          });
        }
        setEvaluation(result);
        setSubmitted(false);
        setIsEvaluating(false);
        return;
      }

      // Secondary fallback ONLY for browsers without Web Speech API (e.g. Firefox) when audio blob exists
      let audioBase64: string | undefined;
      let mimeType: string | undefined;
      if (audioBlob && audioBlob.size > 400) {
        audioBase64 = await blobToBase64(audioBlob);
        mimeType = audioBlob.type || 'audio/webm';
      }

      if (!audioBase64) {
        const errCode = speechErrorRef.current;
        if (errCode === 'network') {
          setErrorMsg(
            'ব্রাউজার থেকে আরবি স্পিচ সার্ভারে সংযোগ করা যায়নি (নেটওয়ার্ক/ব্রাউজার সীমাবদ্ধতা)। সরাসরি Google Chrome ব্রাউজারে খুলুন অথবা নিচে আরবি লিখে যাচাই করুন।',
          );
          setShowManualInput(true);
        } else if (errCode === 'audio-capture' || errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          setErrorMsg(
            'মাইক্রোফোন চালু করতে সমস্যা হয়েছে। অন্য অ্যাপ মাইক ব্যবহার করছে কিনা দেখুন ও ব্রাউজারে মাইকের অনুমতি দিন, অথবা নিচে আরবি লিখে যাচাই করুন।',
          );
          setShowManualInput(true);
        } else if (hadVoiceActivityRef.current || activeVoiceMsRef.current >= 400) {
          setErrorMsg(
            'মাইকে আপনার কণ্ঠ শোনা গেছে, কিন্তু এই ব্রাউজারের আরবি স্পিচ শনাক্তকরণ কাজ করেনি। সরাসরি Google Chrome অ্যাপ ব্যবহার করুন অথবা নিচে আরবি লিখে যাচাই করুন।',
          );
          setShowManualInput(true);
        } else {
          setErrorMsg(
            'কোনো তিলাওয়াত শোনা যায়নি। মাইকের কাছে স্পষ্ট কণ্ঠে আবার পড়ুন অথবা নিচে আরবি লিখে যাচাই করুন।',
          );
        }
        setIsEvaluating(false);
        return;
      }

      if (navigator.onLine) {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 25000);
        try {
          const resp = await fetch('/api/recite/evaluate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              audioBase64,
              mimeType,
              browserTranscript: cleanTranscript,
              targetAyahs: displayedAyahs,
              surahNameBn: surahMeta.nameBn,
            }),
          });
          window.clearTimeout(timeoutId);

          const contentType = resp.headers.get('content-type') || '';
          const isJson = contentType.includes('application/json');

          if (resp.ok && isJson) {
            const data = (await resp.json()) as RecitationEvaluation;
            if (recordingStartMsRef.current > 0 && data.transcribedArabic) {
              data.acoustic = buildAcousticAnalysis({
                durationSeconds: durationSec,
                activeVoiceSeconds: activeVoiceMsRef.current / 1000,
                longestStretchSeconds: longestStretchMsRef.current / 1000,
                usedWebAudio: usedWebAudioRef.current,
                spokenWordCount: splitArabicWords(data.transcribedArabic).length,
                targetAyahs: displayedAyahs,
              });
            }
            setEvaluation(data);
            setSubmitted(false);
            setIsEvaluating(false);
            return;
          }

          const errData = isJson
            ? ((await resp.json().catch(() => ({}))) as { error?: string })
            : {};
          setErrorMsg(
            errData.error ||
              'এই ব্রাউজারে সরাসরি ভয়েস শনাক্ত হয়নি। অনুগ্রহ করে Chrome ব্রাউজার ব্যবহার করুন অথবা নিচে আরবি লিখে যাচাই করুন।',
          );
          setShowManualInput(true);
          setIsEvaluating(false);
          return;
        } catch {
          window.clearTimeout(timeoutId);
          setErrorMsg(
            'সরাসরি ভয়েস শনাক্ত করা যায়নি। অনুগ্রহ করে Chrome/Android ব্রাউজারে চেষ্টা করুন অথবা নিচে আরবি লিখে যাচাই করুন।',
          );
          setShowManualInput(true);
          setIsEvaluating(false);
          return;
        }
      }

      setErrorMsg(
        'কোনো আরবি শব্দ শনাক্ত হয়নি। মাইকের কাছে স্পষ্ট কণ্ঠে আবার পড়ুন।',
      );
    } catch {
      setErrorMsg('অডিও প্রক্রিয়া করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setIsEvaluating(false);
    }
  };

  const startMediaRecorderFallback = async (): Promise<boolean> => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      return false;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      return true;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (manualStopRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      mediaStreamRef.current = stream;

      const preferredMime =
        MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : MediaRecorder.isTypeSupported('audio/mp4')
              ? 'audio/mp4'
              : '';

      const recorderOptions: MediaRecorderOptions = preferredMime
        ? { mimeType: preferredMime, audioBitsPerSecond: 32000 }
        : { audioBitsPerSecond: 32000 };
      const recorder = new MediaRecorder(stream, recorderOptions);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };
      recorder.start(250);
      mediaRecorderRef.current = recorder;
      void startWebAudioMonitor(stream);
      setIsRecording(true);
      if (!timerRef.current) {
        timerRef.current = window.setInterval(() => {
          setRecordingSeconds((s) => s + 1);
        }, 1000);
      }
      return true;
    } catch {
      return false;
    }
  };

  const startRecitation = async () => {
    setErrorMsg('');
    setEvaluation(null);
    setSubmitted(false);
    setLiveTranscript('');
    transcriptRef.current = '';
    audioChunksRef.current = [];
    setRecordingSeconds(0);
    setVoiceLevel(0);
    setIsWebAudioActive(false);
    speechErrorRef.current = null;
    hadSpeechResultRef.current = false;
    hadVoiceActivityRef.current = false;
    restartSpeechRef.current = null;
    recordingStartMsRef.current = Date.now();
    activeVoiceMsRef.current = 0;
    currentStretchMsRef.current = 0;
    gapDipMsRef.current = 0;
    longestStretchMsRef.current = 0;
    usedWebAudioRef.current = false;

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    // 1. Primary path (100% Free, No API Key, Unlimited): Browser SpeechRecognition (ar-SA)
    if (SpeechRecCtor) {
      try {
        manualStopRef.current = false;
        let accumulatedFinal = '';
        let switchedToFallback = false;

        const launchRecognizer = () => {
          if (manualStopRef.current || switchedToFallback) return;
          const rec = new SpeechRecCtor();
          rec.lang = 'ar-SA';
          rec.continuous = true;
          rec.interimResults = true;

          let sessionFinal = '';
          let sessionLatest = '';

          rec.onaudiostart = () => {
            if (
              !manualStopRef.current &&
              !switchedToFallback &&
              !disableConcurrentAudioRef.current &&
              !webAudioDelayTimerRef.current &&
              !audioSampleTimerRef.current
            ) {
              // Wait 250ms after SpeechRecognition opens the mic before attaching Web Audio analyser
              webAudioDelayTimerRef.current = window.setTimeout(() => {
                webAudioDelayTimerRef.current = null;
                if (!manualStopRef.current && !switchedToFallback && !disableConcurrentAudioRef.current) {
                  void startWebAudioMonitor();
                }
              }, 250);
            }
          };

          rec.onresult = (event) => {
            let interim = '';
            sessionFinal = '';
            for (let i = 0; i < event.results.length; i++) {
              const chunk = event.results[i][0]?.transcript ?? '';
              if (event.results[i].isFinal) {
                sessionFinal += `${chunk} `;
              } else {
                interim += chunk;
              }
            }
            sessionLatest = `${sessionFinal}${interim}`.trim();
            if (sessionLatest) {
              hadSpeechResultRef.current = true;
            }
            const combined = `${accumulatedFinal}${sessionLatest}`.trim();
            if (combined || !transcriptRef.current) {
              transcriptRef.current = combined;
              setLiveTranscript(combined);
            }
          };

          rec.onerror = (ev) => {
            if (ev.error === 'no-speech') {
              return;
            }

            // If Web Audio monitor was starting or active and caused audio-capture/aborted, release Web Audio immediately
            if (
              (ev.error === 'audio-capture' || ev.error === 'aborted') &&
              (acousticStreamRef.current || webAudioStartingRef.current || webAudioDelayTimerRef.current)
            ) {
              disableConcurrentAudioRef.current = true;
              usedWebAudioRef.current = false;
              stopWebAudioMonitor();
              return;
            }

            if (ev.error === 'not-allowed') {
              speechErrorRef.current = 'not-allowed';
              manualStopRef.current = true;
              stopWebAudioMonitor();
              setErrorMsg(
                'মাইক্রোফোনের অনুমতি দেওয়া হয়নি। ব্রাউজার থেকে মাইক অনুমতি দিন অথবা নিচের বিকল্প ব্যবহার করুন।',
              );
              setShowManualInput(true);
              setIsRecording(false);
              if (timerRef.current) {
                window.clearInterval(timerRef.current);
                timerRef.current = null;
              }
              return;
            }

            // Fatal SpeechRecognition errors (network / service-not-allowed / language-not-supported / unrecoverable audio-capture):
            // Switch smoothly to MediaRecorder fallback so user audio isn't lost.
            if (
              ev.error === 'network' ||
              ev.error === 'service-not-allowed' ||
              ev.error === 'language-not-supported' ||
              ev.error === 'audio-capture'
            ) {
              speechErrorRef.current = ev.error;
              switchedToFallback = true;
              recognitionRef.current = null;
              stopWebAudioMonitor();
              try {
                rec.abort?.();
              } catch {
                // ignore
              }
              void startMediaRecorderFallback().then((started) => {
                if (!started && !manualStopRef.current) {
                  manualStopRef.current = true;
                  setIsRecording(false);
                  if (timerRef.current) {
                    window.clearInterval(timerRef.current);
                    timerRef.current = null;
                  }
                  setErrorMsg(
                    ev.error === 'network'
                      ? 'স্পিচ সার্ভিসে সংযোগ পাওয়া যায়নি। Google Chrome ব্যবহার করুন অথবা নিচে আরবি লিখে যাচাই করুন।'
                      : 'মাইক্রোফোন চালু করা যায়নি। অনুগ্রহ করে মাইকের অনুমতি দিন অথবা নিচে আরবি লিখে যাচাই করুন।',
                  );
                  setShowManualInput(true);
                }
              });
            }
          };

          rec.onend = () => {
            if (sessionFinal.trim()) {
              accumulatedFinal = `${accumulatedFinal}${sessionFinal}`;
            } else if (sessionLatest.trim()) {
              accumulatedFinal = `${accumulatedFinal}${sessionLatest} `;
            }
            if (!manualStopRef.current && !switchedToFallback) {
              try {
                launchRecognizer();
              } catch {
                // Stop gracefully if browser blocks restart
              }
            }
          };

          rec.start();
          recognitionRef.current = rec;
        };

        restartSpeechRef.current = launchRecognizer;
        launchRecognizer();
        setIsRecording(true);
        timerRef.current = window.setInterval(() => {
          setRecordingSeconds((s) => s + 1);
        }, 1000);
        return;
      } catch {
        // Fall through to MediaRecorder fallback if SpeechRecognition constructor fails
      }
    }

    // 2. Fallback ONLY for browsers without Web Speech API (e.g., Firefox)
    const fallbackOk = await startMediaRecorderFallback();
    if (fallbackOk) {
      return;
    }

    setErrorMsg('মাইক্রোফোন চালু করা যায়নি বা এই ব্রাউজারে সমর্থিত নয়। অনুগ্রহ করে Google Chrome ব্যবহার করুন বা নিচে আরবি লিখে যাচাই করুন।');
    setShowManualInput(true);
  };

  const stopRecitation = () => {
    setIsRecording(false);
    manualStopRef.current = true;
    stopWebAudioMonitor();
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const activeRec = recognitionRef.current;
    if (activeRec) {
      let finished = false;
      const finalize = () => {
        if (finished) return;
        finished = true;
        recognitionRef.current = null;
        runEvaluation(null, transcriptRef.current);
      };
      const safetyTimer = window.setTimeout(finalize, 650);
      activeRec.onend = () => {
        window.clearTimeout(safetyTimer);
        finalize();
      };
      try {
        activeRec.stop();
      } catch {
        window.clearTimeout(safetyTimer);
        finalize();
      }
      return;
    }

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        mediaRecorderRef.current = null;
        runEvaluation(blob, transcriptRef.current);
      };
      recorder.stop();
    } else {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      runEvaluation(null, transcriptRef.current);
    }
  };

  const handleManualEvaluate = () => {
    if (!manualArabicText.trim()) {
      setErrorMsg('যাচাই করার জন্য আরবি তিলাওয়াত লিখুন।');
      return;
    }
    recordingStartMsRef.current = 0;
    usedWebAudioRef.current = false;
    runEvaluation(null, manualArabicText.trim());
  };

  const handleSubmitSabak = () => {
    if (!evaluation || !activeStudent || submitted) return;
    const newRecord: SabakRecord = {
      id: `rec-${Date.now()}`,
      date: getLocalDateKey(),
      timestamp: new Date().toISOString(),
      studentId: activeStudent.id,
      studentName: activeStudent.name,
      para: selectedPara,
      surahId: selectedSurahId,
      surahNameBn: surahMeta.nameBn,
      ayahFrom,
      ayahTo,
      sabakType,
      score: evaluation.score,
      mistakesCount: evaluation.mistakesCount,
      weakAyahs: evaluation.weakAyahNumbers,
    };
    onSaveRecord(newRecord);
    setSubmitted(true);
  };

  const handleRetry = () => {
    setEvaluation(null);
    setSubmitted(false);
    setLiveTranscript('');
    setErrorMsg('');
  };

  // Student progress stats
  const studentStreak = useMemo(
    () => (activeStudent ? calculateStreak(records, activeStudent.id) : 0),
    [records, activeStudent],
  );
  const weeklyDays = useMemo(
    () => (activeStudent ? calculateWeeklyActiveDays(records, activeStudent.id) : 0),
    [records, activeStudent],
  );
  const studentRecentRecords = useMemo(
    () =>
      activeStudent
        ? records.filter((r) => r.studentId === activeStudent.id).slice(0, 5)
        : [],
    [records, activeStudent],
  );

  const formattedTimer = `${toBnDigits(String(Math.floor(recordingSeconds / 60)).padStart(2, '0'))}:${toBnDigits(String(recordingSeconds % 60).padStart(2, '0'))}`;

  return (
    <div className="space-y-5">
      {/* Top Row: Student Selector + Streak & Weekly Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#DDE7E2] p-4 flex flex-col justify-between gap-3">
          <div>
            <label
              htmlFor="active-student-select"
              className="block text-xs font-semibold text-[#476357] mb-1.5"
            >
              ছাত্র নির্বাচন করুন
            </label>
            <select
              id="active-student-select"
              value={activeStudent?.id ?? ''}
              onChange={(e) => onSelectStudent(e.target.value)}
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-[#11261E] font-semibold text-base focus:outline-none focus:border-[#0B3D2E] focus:ring-2 focus:ring-[#0B3D2E]/15"
            >
              {students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} — পারা {toBnDigits(st.currentPara)} ({st.jamaat})
                </option>
              ))}
            </select>
          </div>
          {activeStudent && (
            <p className="text-xs text-[#4C665B]">
              বর্তমান পারা: {toBnDigits(activeStudent.currentPara)} · সম্পন্ন পারা:{' '}
              {toBnDigits(activeStudent.completedParas)}/৩০
            </p>
          )}
        </div>

        {/* Daily Streak & Weekly Progress Bar */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#DDE7E2] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#FCF6E6] border border-[#EADCB6] flex items-center justify-center text-[#B88A2E] shrink-0">
              <Flame className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#4C665B]">দৈনিক ধারাবাহিকতা</p>
              <p className="text-2xl font-bold text-[#0B3D2E] tabular-nums">
                {toBnDigits(studentStreak)} দিন
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-[#4C665B] mb-1.5">
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-[#0B3D2E]" />
                সাপ্তাহিক অগ্রগতি
              </span>
              <span className="font-bold text-[#0B3D2E] tabular-nums">
                {toBnDigits(weeklyDays)}/৭ দিন
              </span>
            </div>
            <div
              className="w-full h-3 rounded-full bg-[#EAF1ED] overflow-hidden"
              role="progressbar"
              aria-valuenow={weeklyDays}
              aria-valuemin={0}
              aria-valuemax={7}
              aria-label="সাপ্তাহিক অগ্রগতি"
            >
              <div
                className="h-full rounded-full bg-[#0B3D2E] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.round((weeklyDays / 7) * 100))}%` }}
              />
            </div>
            <p className="text-[11px] text-[#5B7469] mt-1">
              নিয়মিত ৭ দিন সবক জমা দিলে সাপ্তাহিক লক্ষ্য পূর্ণ হবে
            </p>
          </div>
        </div>
      </div>

      {/* Main Two-Column Workspace on Desktop, Single Column Mobile-First */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left/Top Column: Sabak Controls + Mushaf Selector + Mic CTA */}
        <div className="lg:col-span-5 space-y-4">
          {/* 1. Sabak Type Picker */}
          <div className="bg-white rounded-2xl border border-[#DDE7E2] p-4">
            <p className="text-xs font-semibold text-[#476357] mb-2.5">সবকের ধরন বেছে নিন</p>
            <div className="grid grid-cols-3 gap-2">
              {(['sabak', 'sabqi', 'manzil'] as SabakType[]).map((type) => {
                const active = sabakType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setSabakType(type)}
                    className={`min-h-[58px] px-2 py-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center ${
                      active
                        ? 'bg-[#0B3D2E] text-white border-[#0B3D2E] shadow-xs'
                        : 'bg-[#F7FAF8] text-[#17352A] border-[#D6E3DC] hover:bg-[#EDF4F0]'
                    }`}
                  >
                    <span className="text-sm sm:text-base font-bold leading-tight whitespace-nowrap">
                      {SABAK_TYPE_LABELS[type].label}
                    </span>
                    <span
                      className={`text-[11px] mt-0.5 leading-tight ${
                        active ? 'text-[#E8D7A8]' : 'text-[#556E63]'
                      }`}
                    >
                      {type === 'sabak' ? 'নতুন' : type === 'sabqi' ? 'সদ্য মুখস্থ' : 'পুরনো পারা'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Para / Surah / Ayah Range Picker */}
          <div className="bg-white rounded-2xl border border-[#DDE7E2] p-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
              <div>
                <label
                  htmlFor="para-select"
                  className="block text-xs font-semibold text-[#476357] mb-1.5"
                >
                  পারা (১–৩০)
                </label>
                <select
                  id="para-select"
                  value={selectedPara}
                  onChange={(e) => handleParaChange(Number(e.target.value))}
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-[#11261E] font-medium text-sm sm:text-base focus:outline-none focus:border-[#0B3D2E]"
                >
                  {ALL_JUZ.map((j) => (
                    <option key={j.juz} value={j.juz}>
                      পারা {toBnDigits(j.juz)} — {j.nameBn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="surah-select"
                  className="block text-xs font-semibold text-[#476357] mb-1.5"
                >
                  সূরা (মোট ১১৪টি সূরা)
                </label>
                <select
                  id="surah-select"
                  value={selectedSurahId}
                  onChange={(e) => handleSurahChange(Number(e.target.value))}
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-[#11261E] font-medium text-sm sm:text-base focus:outline-none focus:border-[#0B3D2E]"
                >
                  {ALL_SURAHS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {toBnDigits(s.id)}. {s.nameBn} ({s.nameAr}) — {toBnDigits(s.totalVerses)} আয়াত
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Ayah From - To */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="ayah-from"
                  className="block text-xs font-semibold text-[#476357] mb-1.5"
                >
                  আয়াত থেকে
                </label>
                <select
                  id="ayah-from"
                  value={ayahFrom}
                  onChange={(e) => handleAyahFromChange(Number(e.target.value))}
                  className="w-full min-h-[46px] px-3 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-[#11261E] font-semibold text-base tabular-nums focus:outline-none focus:border-[#0B3D2E]"
                >
                  {Array.from({ length: surahMeta.totalVerses }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      আয়াত {toBnDigits(n)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="ayah-to"
                  className="block text-xs font-semibold text-[#476357] mb-1.5"
                >
                  আয়াত পর্যন্ত
                </label>
                <select
                  id="ayah-to"
                  value={ayahTo}
                  onChange={(e) => handleAyahToChange(Number(e.target.value))}
                  className="w-full min-h-[46px] px-3 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-[#11261E] font-semibold text-base tabular-nums focus:outline-none focus:border-[#0B3D2E]"
                >
                  {Array.from(
                    { length: surahMeta.totalVerses - ayahFrom + 1 },
                    (_, i) => ayahFrom + i,
                  ).map((n) => (
                    <option key={n} value={n}>
                      আয়াত {toBnDigits(n)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 3. Big Red Mic Button */}
          <div className="bg-white rounded-2xl border border-[#DDE7E2] p-5 text-center">
            <div className="relative inline-flex items-center justify-center">
              {isRecording && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-[#C62828]/35 animate-mic-ripple"
                />
              )}
              <button
                type="button"
                disabled={loadingSurah || surahError || isEvaluating}
                onClick={isRecording ? stopRecitation : startRecitation}
                className={`relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full flex flex-col items-center justify-center text-white font-bold shadow-md transition-transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                  isRecording
                    ? 'bg-[#991B1B] ring-4 ring-[#FCA5A5]'
                    : 'bg-[#C62828] hover:bg-[#B71C1C]'
                }`}
                aria-label={isRecording ? 'তিলাওয়াত থামান' : 'তিলাওয়াত শুরু করো'}
              >
                {isEvaluating ? (
                  <Loader2 className="w-9 h-9 animate-spin" />
                ) : isRecording ? (
                  <Square className="w-8 h-8 fill-white" />
                ) : (
                  <Mic className="w-10 h-10" />
                )}
              </button>
            </div>

            <div className="mt-3.5">
              <button
                type="button"
                disabled={loadingSurah || surahError || isEvaluating}
                onClick={isRecording ? stopRecitation : startRecitation}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl font-bold text-base sm:text-lg text-white bg-[#C62828] hover:bg-[#B71C1C] active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
              >
                {isEvaluating
                  ? 'তিলাওয়াত যাচাই করা হচ্ছে...'
                  : isRecording
                    ? `তিলাওয়াত থামান (${formattedTimer})`
                    : 'তিলাওয়াত শুরু করো'}
              </button>
            </div>

            <p className="mt-2 text-xs text-[#556E63]">
              {isRecording
                ? 'শুনছি... স্পষ্ট কণ্ঠে তিলাওয়াত শেষ করে লাল বাটনে চাপ দিন।'
                : 'এক হাতে সহজেই বাটনে চাপ দিয়ে তিলাওয়াত শুরু করুন'}
            </p>

            {/* Live voice wave level meter when Web Audio API is active */}
            {isRecording && isWebAudioActive && (
              <div className="mt-2.5 max-w-[220px] mx-auto" aria-hidden="true">
                <div className="h-1.5 w-full rounded-full bg-[#E5EFEA] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0B3D2E] transition-all duration-75"
                    style={{ width: `${Math.max(8, voiceLevel)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Live transcript preview while speaking */}
            {isRecording && liveTranscript && (
              <div
                dir="rtl"
                className="mt-3 p-3 rounded-xl bg-[#F4F8F5] border border-[#DDE7E2] font-quran text-xl text-[#0B3D2E] text-right leading-loose"
              >
                {liveTranscript}
              </div>
            )}

            {/* Error state */}
            {errorMsg && (
              <div
                role="alert"
                className="mt-3 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs sm:text-sm flex items-start gap-2 text-left"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Subtle fallback for devices without mic */}
            <div className="mt-3 pt-3 border-t border-[#EEF3F0]">
              <button
                type="button"
                onClick={() => setShowManualInput((v) => !v)}
                className="text-xs font-medium text-[#476357] hover:text-[#0B3D2E] inline-flex items-center gap-1.5 min-h-[36px] cursor-pointer"
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>
                  {showManualInput ? 'লিখে যাচাই বন্ধ করুন' : 'মাইক না থাকলে আরবি লিখে যাচাই করুন'}
                </span>
              </button>

              {showManualInput && (
                <div className="mt-2 space-y-2 text-left">
                  <textarea
                    dir="rtl"
                    rows={3}
                    value={manualArabicText}
                    onChange={(e) => setManualArabicText(e.target.value)}
                    placeholder="এখানে তিলাওয়াতের আরবি শব্দ লিখুন..."
                    className="w-full p-3 rounded-xl border border-[#CAD9D1] bg-[#FAFBF9] font-quran text-xl text-right focus:outline-none focus:border-[#0B3D2E]"
                  />
                  <button
                    type="button"
                    disabled={isEvaluating || loadingSurah || surahError}
                    onClick={handleManualEvaluate}
                    className="w-full min-h-[44px] rounded-xl bg-[#0B3D2E] text-white text-sm font-semibold hover:bg-[#093024] disabled:opacity-50 cursor-pointer"
                  >
                    যাচাই করুন
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right/Bottom Column: Authentic Uthmani Mushaf Display + Evaluation Result */}
        <div className="lg:col-span-7 space-y-5">
          {/* Verified Uthmani Quran Text Card */}
          <section
            aria-label="পবিত্র কুরআনের আয়াত"
            className="bg-white rounded-2xl border border-[#DDE7E2] shadow-xs overflow-hidden"
          >
            {/* Surah Header */}
            <div className="px-4 sm:px-6 py-4 bg-[#0B3D2E] text-white islamic-pattern-subtle border-b border-[#C99A3B]/45 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#E8D7A8]">
                  পারা {toBnDigits(selectedPara)} · {SABAK_TYPE_LABELS[sabakType].label} · আয়াত{' '}
                  {toBnDigits(ayahFrom)}–{toBnDigits(ayahTo)}
                </p>
                <h2 className="text-lg sm:text-xl font-bold text-white mt-0.5 flex items-center gap-2.5">
                  <span>{surahMeta.nameBn}</span>
                  <span className="font-quran text-xl sm:text-2xl text-[#E8C56E] font-normal">
                    {surahMeta.nameAr}
                  </span>
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setHideTextForHifz((h) => !h)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {hideTextForHifz ? (
                  <>
                    <Eye className="w-4 h-4" />
                    <span>আয়াত দেখুন</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-4 h-4" />
                    <span>মুখস্থ পরীক্ষা</span>
                  </>
                )}
              </button>
            </div>

            {/* Ayah List */}
            <div className="p-4 sm:p-6">
              {loadingSurah ? (
                <div className="py-12 flex flex-col items-center justify-center text-[#4C665B] gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0B3D2E]" />
                  <p className="text-sm">বিশুদ্ধ উসমানী আয়াত লোড হচ্ছে...</p>
                </div>
              ) : surahError || displayedAyahs.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-base font-bold text-[#991B1B]">যাচাই করা যায়নি</p>
                  <p className="text-xs sm:text-sm text-[#556E63]">
                    নির্বাচিত আয়াতগুলো এই মুহূর্তে যাচাই করা সম্ভব হয়নি। অনুগ্রহ করে সংযোগ পরীক্ষা
                    করে আবার চেষ্টা করুন।
                  </p>
                </div>
              ) : hideTextForHifz ? (
                <div className="py-10 text-center space-y-2 bg-[#F7FAF8] rounded-xl border border-dashed border-[#BFD0C7] px-4">
                  <BookOpenCheck className="w-8 h-8 text-[#0B3D2E] mx-auto" />
                  <p className="text-base font-bold text-[#0B3D2E]">মুখস্থ পরীক্ষা চালু আছে</p>
                  <p className="text-xs sm:text-sm text-[#4C665B]">
                    না দেখে {surahMeta.nameBn}-এর {toBnDigits(ayahFrom)} থেকে {toBnDigits(ayahTo)}{' '}
                    নং আয়াত তিলাওয়াত করুন। প্রয়োজন হলে উপরের &ldquo;আয়াত দেখুন&rdquo; বাটনে
                    চাপুন।
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Show Bismillah when starting at Ayah 1 (except Surah 1 where Ayah 1 is Bismillah, and Surah 9) */}
                  {ayahFrom === 1 && selectedSurahId !== 1 && selectedSurahId !== 9 && (
                    <div
                      dir="rtl"
                      className="font-quran text-2xl sm:text-3xl text-center text-[#0B3D2E] pb-3 border-b border-[#EDF3EF]"
                    >
                      {BISMILLAH_UTHMANI}
                    </div>
                  )}

                  <div className="divide-y divide-[#EEF3F0]">
                    {displayedAyahs.map((ayah) => (
                      <div key={ayah.number} className="py-3.5 first:pt-1 last:pb-1">
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-xs font-semibold text-[#7A8F86] pt-2 shrink-0 tabular-nums">
                            {toBnDigits(ayah.number)}
                          </span>
                          <p
                            dir="rtl"
                            className="font-quran text-2xl sm:text-[32px] leading-[2.45] text-[#0E241C] text-right flex-1"
                          >
                            {ayah.text}{' '}
                            <span className="text-[#B88A2E] text-xl sm:text-2xl select-none">
                              ﴿{toArabicDigits(ayah.number)}﴾
                            </span>
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Instant Evaluation Result Card */}
          {evaluation && (
            <RecitationResultCard
              evaluation={evaluation}
              submitted={submitted}
              onRetry={handleRetry}
              onSubmit={handleSubmitSabak}
            />
          )}

          {/* Recent Sabak Register Entries for Active Student */}
          {studentRecentRecords.length > 0 && (
            <section className="bg-white rounded-2xl border border-[#DDE7E2] p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-[#0B3D2E]">
                  {activeStudent?.name}-এর সাম্প্রতিক সবক রেজিস্টার
                </h3>
                <span className="text-xs text-[#556E63] tabular-nums">
                  সর্বশেষ {toBnDigits(studentRecentRecords.length)}টি
                </span>
              </div>
              <div className="divide-y divide-[#EEF3F0]">
                {studentRecentRecords.map((rec) => (
                  <div
                    key={rec.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#11261E] truncate">
                        {rec.surahNameBn} ({toBnDigits(rec.ayahFrom)}–{toBnDigits(rec.ayahTo)} আয়াত)
                      </p>
                      <p className="text-xs text-[#556E63]">
                        {formatBnDate(rec.date)} · {SABAK_TYPE_LABELS[rec.sabakType].label} · ভুল{' '}
                        {toBnDigits(rec.mistakesCount)}টি
                      </p>
                    </div>
                    <div
                      className={`font-bold text-base tabular-nums shrink-0 ${
                        rec.score < 70
                          ? 'text-[#C62828]'
                          : rec.score >= 85
                            ? 'text-[#15803D]'
                            : 'text-[#B88A2E]'
                      }`}
                    >
                      {toBnDigits(rec.score)}/১০০
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
