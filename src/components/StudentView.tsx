import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Keyboard,
  Loader2,
  Mic,
  Play,
  Square,
} from 'lucide-react';
import {
  ALL_JUZ,
  ALL_SURAHS,
  getJuzCompletionFromSabak,
  getJuzForSurahAyah,
  getJuzMeta,
  getJuzTotalAyahs,
  getNextKhatamRange,
  getSurahCompletionFromSabak,
  getSurahMeta,
  isSurahAyahRangeInJuz,
} from '../data/quranMeta';
import { fetchVerifiedSurah } from '../services/quranService';
import {
  encodePcm16kToWavBlob,
  registerExternalAudioStopper,
  registerRecordedPcm16k,
  stopQuranAudio,
  unregisterRecordedPcm16k,
} from '../services/quranAudioService';
import {
  getQuranAiState,
  getSavedEngineMode,
  loadQuranAiModel,
  saveEngineMode,
  transcribeWithQuranAiWorker,
  type RecitationEngineMode,
} from '../services/quranAiService';
import {
  buildNoiseFilterChain,
  ENHANCED_MIC_CONSTRAINTS,
  getWhisperState,
  QuranWhisperLiveSession,
} from '../services/quranWhisperService';
import { decodeBlobTo16kMonoFloat32, trimSilencePcm16k } from '../utils/audioResample';
import { transcribeViaCloudApi } from '../services/cloudTranscribeService';
import type {
  KhatamGoalMode,
  PersonalKhatamState,
  QuranAyah,
  QuranSurahData,
  RecitationEvaluation,
  SabakRecord,
  SabakType,
  Student,
} from '../types/hifz';
import {
  alignSpokenWordsToPcmRanges,
  arabicWordSimilarity,
  buildAcousticAnalysis,
  evaluateRecitationDeterministic,
  normalizeArabicWord,
  splitArabicWords,
  type WordAudioRange,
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
import { PersonalKhatamPanel } from './PersonalKhatamPanel';
import { RecitationResultCard } from './RecitationResultCard';
import { WeeklyProgressChart } from './WeeklyProgressChart';
import type { StreakMilestone } from '../utils/khatamStreak';

const BISMILLAH_UTHMANI = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';
const SCRIPT_STYLE_STORAGE_KEY = 'hifz_ustad_script_style_v1';
const FONT_STEP_STORAGE_KEY = 'hifz_ustad_font_step_v1';

type QuranScriptStyle = 'uthmani' | 'nurani';

const ARABIC_FONT_SIZE_CLASSES = [
  'text-[22px] sm:text-[26px] leading-[2.25] sm:leading-[2.35]',
  'text-[26px] sm:text-[32px] leading-[2.35] sm:leading-[2.45]',
  'text-[30px] sm:text-[36px] leading-[2.4] sm:leading-[2.5]',
  'text-[34px] sm:text-[42px] leading-[2.45] sm:leading-[2.55]',
] as const;

function loadSavedScriptStyle(): QuranScriptStyle {
  try {
    return localStorage.getItem(SCRIPT_STYLE_STORAGE_KEY) === 'nurani' ? 'nurani' : 'uthmani';
  } catch {
    return 'uthmani';
  }
}

function loadSavedFontStep(): number {
  try {
    const parsed = Number(localStorage.getItem(FONT_STEP_STORAGE_KEY));
    if (Number.isInteger(parsed) && parsed >= 0 && parsed < ARABIC_FONT_SIZE_CLASSES.length) {
      return parsed;
    }
    return 1;
  } catch {
    return 1;
  }
}

/**
 * Cleanly appends a restarted mobile/desktop SpeechRecognition chunk while
 * removing duplicated overlap words emitted across recognizer restart boundaries
 * without swallowing genuine intentional repetitions within a phrase.
 */
function appendDedupedSpeechChunk(
  accumulated: string,
  incoming: string,
  lastCommittedChunk: string,
  isMobile: boolean,
): string {
  const accTrim = accumulated.trim();
  const incTrim = incoming.trim();
  if (!incTrim) return accTrim;
  if (!accTrim) return incTrim;

  const accWords = accTrim.split(/\s+/).filter(Boolean);
  const incWords = incTrim.split(/\s+/).filter(Boolean);
  if (incWords.length === 0) return accTrim;

  const accNorm = accWords.map((w) => normalizeArabicWord(w));
  const incNorm = incWords.map((w) => normalizeArabicWord(w));

  // Skip exact full-chunk replay emitted by mobile recognizers right after restart
  if (lastCommittedChunk.trim() && incWords.length >= 2) {
    const lastNorm = lastCommittedChunk
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => normalizeArabicWord(w));
    if (
      lastNorm.length === incNorm.length &&
      lastNorm.every((w, i) => w.length > 0 && w === incNorm[i])
    ) {
      return accTrim;
    }
  }

  // Remove multi-word suffix/prefix overlap across restart boundary
  const maxOverlap = Math.min(5, accNorm.length, incNorm.length);
  for (let k = maxOverlap; k >= 2; k--) {
    let matches = true;
    for (let i = 0; i < k; i++) {
      const a = accNorm[accNorm.length - k + i];
      const b = incNorm[i];
      if (!a || a !== b) {
        matches = false;
        break;
      }
    }
    if (matches) {
      const remainder = incWords.slice(k).join(' ').trim();
      return remainder ? `${accTrim} ${remainder}` : accTrim;
    }
  }

  // On mobile restart, also trim a single replayed boundary word when followed by new words
  if (
    isMobile &&
    incWords.length >= 2 &&
    accNorm.length >= 1 &&
    incNorm[0] &&
    incNorm[0] === accNorm[accNorm.length - 1] &&
    incNorm[0] !== incNorm[1]
  ) {
    const remainder = incWords.slice(1).join(' ').trim();
    return remainder ? `${accTrim} ${remainder}` : accTrim;
  }

  return `${accTrim} ${incTrim}`;
}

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
  onsoundstart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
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
  mode?: 'student' | 'khatam';
  personalMode?: boolean;
  isLoggedIn?: boolean;
  onRequireLogin?: (reason: string) => void;
  madrasaName?: string;
  students: Student[];
  activeStudentId: string;
  onSelectStudent: (id: string) => void;
  onAddStudent: (student: Omit<Student, 'id' | 'createdAt'>) => void;
  records: SabakRecord[];
  onSaveRecord: (record: SabakRecord) => void;
  practicePreset: PracticePreset | null;
  onConsumePreset: () => void;
  khatamState?: PersonalKhatamState;
  onLogKhatamSession?: (entry: {
    para: number;
    surahId: number;
    surahNameBn: string;
    ayahFrom: number;
    ayahTo: number;
    score?: number;
    mistakesCount?: number;
    source: 'recitation' | 'manual';
  }) => void;
  onUpdateKhatamGoal?: (
    goalMode: KhatamGoalMode,
    dailyGoal: number,
    weeklyGoal: number,
  ) => void;
  onUpdateKhatamReaderName?: (name: string) => void;
  onUpdateKhatamManualPosition?: (surahId: number, ayah: number) => void;
  onResetKhatam?: () => void;
  onCelebrateMilestone?: (milestone: StreakMilestone) => void;
}

export function StudentView({
  mode = 'student',
  personalMode = false,
  isLoggedIn = false,
  onRequireLogin,
  madrasaName,
  students,
  activeStudentId,
  onSelectStudent,
  onAddStudent,
  records,
  onSaveRecord,
  practicePreset,
  onConsumePreset,
  khatamState,
  onLogKhatamSession,
  onUpdateKhatamGoal,
  onUpdateKhatamReaderName,
  onUpdateKhatamManualPosition,
  onResetKhatam,
  onCelebrateMilestone,
}: StudentViewProps) {
  const isKhatamMode = mode === 'khatam' && Boolean(khatamState);
  const hideMadrasaFeatures = personalMode || isKhatamMode;
  const [sabakType, setSabakType] = useState<SabakType>('sabak');
  const [selectedPara, setSelectedPara] = useState<number>(1);
  const [selectedSurahId, setSelectedSurahId] = useState<number>(1); // সূরা ফাতিহা
  const [ayahFrom, setAyahFrom] = useState<number>(1);
  const [ayahTo, setAyahTo] = useState<number>(5);
  const [progressScope, setProgressScope] = useState<'surah' | 'juz'>('surah');

  const [surahData, setSurahData] = useState<QuranSurahData | null>(null);
  const [loadingSurah, setLoadingSurah] = useState<boolean>(true);
  const [surahError, setSurahError] = useState<boolean>(false);
  const [hideTextForHifz, setHideTextForHifz] = useState<boolean>(false);
  const [scriptStyle, setScriptStyle] = useState<QuranScriptStyle>(() => loadSavedScriptStyle());
  const [arabicFontStep, setArabicFontStep] = useState<number>(() => loadSavedFontStep());
  const [playingMushafAyah, setPlayingMushafAyah] = useState<number | null>(null);
  const [loadingMushafAyah, setLoadingMushafAyah] = useState<number | null>(null);
  const [mushafAudioError, setMushafAudioError] = useState<string>('');

  // Recitation state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [liveCaptureMode, setLiveCaptureMode] = useState<'speech' | 'whisper' | 'recorder'>('speech');
  const [liveConfirmedTranscript, setLiveConfirmedTranscript] = useState<string>('');
  const [liveInterimTranscript, setLiveInterimTranscript] = useState<string>('');
  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [evaluation, setEvaluation] = useState<RecitationEvaluation | null>(null);
  const [submitted, setSubmitted] = useState<boolean>(false);

  // Optional fallback text input if mic is blocked/unavailable on a device
  const [showManualInput, setShowManualInput] = useState<boolean>(false);
  const [manualArabicText, setManualArabicText] = useState<string>('');

  const [voiceLevel, setVoiceLevel] = useState<number>(0);
  const [isWebAudioActive, setIsWebAudioActive] = useState<boolean>(false);

  // Dual Engine Mode: নরমাল মোড (দ্রুত যাচাই) vs অফলাইন এআই মোড (উন্নত যাচাই)
  const [engineMode, setEngineMode] = useState<RecitationEngineMode>(() => getSavedEngineMode());
  const [suggestOfflineAi, setSuggestOfflineAi] = useState<boolean>(false);
  const [liveChunkStats, setLiveChunkStats] = useState<{
    completed: number;
    pending: number;
  }>({ completed: 0, pending: 0 });
  const [quickStudentName, setQuickStudentName] = useState<string>('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const passiveRecorderRef = useRef<MediaRecorder | null>(null);
  const passiveChunksRef = useRef<Blob[]>([]);
  const passiveStreamRef = useRef<MediaStream | null>(null);
  const passiveRecorderActiveRef = useRef<boolean>(false);
  const lastUserAudioUrlRef = useRef<string | null>(null);
  const liveWhisperSessionRef = useRef<QuranWhisperLiveSession | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const speechOnFinalEndRef = useRef<(() => void) | null>(null);
  const speechInstanceRunningRef = useRef<boolean>(false);
  const companionStopFnRef = useRef<(() => void) | null>(null);
  const transcriptRef = useRef<string>('');
  const manualStopRef = useRef<boolean>(false);
  const timerRef = useRef<number | null>(null);
  const speechRestartTimerRef = useRef<number | null>(null);
  const speechNoResultTimerRef = useRef<number | null>(null);
  const prewarmedAudioCtxRef = useRef<AudioContext | null>(null);

  // Speech diagnostics & fallback refs
  const speechErrorRef = useRef<string | null>(null);
  const hadSpeechResultRef = useRef<boolean>(false);
  const hadVoiceActivityRef = useRef<boolean>(false);
  const usedOfflineAiFallbackRef = useRef<boolean>(false);
  const evalSessionIdRef = useRef<number>(0);

  // Web Audio API acoustic measurement refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const noiseFilterChainRef = useRef<{ output: AudioNode; disconnect: () => void } | null>(null);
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
  const liveCardRef = useRef<HTMLDivElement | null>(null);
  const liveTranscriptBoxRef = useRef<HTMLDivElement | null>(null);
  const mushafAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopMushafAudio = () => {
    const audio = mushafAudioRef.current;
    if (audio) {
      audio.onplaying = null;
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // ignore
      }
      mushafAudioRef.current = null;
    }
    setPlayingMushafAyah(null);
    setLoadingMushafAyah(null);
  };

  // Ensure Result Card / Qari audio playback stops any active Mushaf ayah audio cleanly
  useEffect(() => {
    return registerExternalAudioStopper(() => {
      const audio = mushafAudioRef.current;
      if (audio) {
        audio.onplaying = null;
        audio.onended = null;
        audio.onerror = null;
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          // ignore
        }
        mushafAudioRef.current = null;
      }
      setPlayingMushafAyah(null);
      setLoadingMushafAyah(null);
    });
  }, []);

  const handleToggleMushafAyahAudio = async (ayahNumber: number) => {
    stopQuranAudio();

    if (playingMushafAyah === ayahNumber || loadingMushafAyah === ayahNumber) {
      stopMushafAudio();
      return;
    }

    stopMushafAudio();
    setMushafAudioError('');

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setMushafAudioError('ইন্টারনেট সংযোগ নেই। কারী তিলাওয়াত শুনতে ইন্টারনেট চালু করুন।');
      return;
    }

    const paddedSurah = String(selectedSurahId).padStart(3, '0');
    const paddedAyah = String(ayahNumber).padStart(3, '0');
    const url = `https://everyayah.com/data/Husary_128kbps/${paddedSurah}${paddedAyah}.mp3`;

    const audio = new Audio(url);
    audio.preload = 'auto';
    mushafAudioRef.current = audio;
    setLoadingMushafAyah(ayahNumber);

    audio.onplaying = () => {
      if (mushafAudioRef.current !== audio) return;
      setLoadingMushafAyah(null);
      setPlayingMushafAyah(ayahNumber);
    };

    audio.onended = () => {
      if (mushafAudioRef.current !== audio) return;
      mushafAudioRef.current = null;
      setLoadingMushafAyah(null);
      setPlayingMushafAyah(null);
    };

    audio.onerror = () => {
      if (mushafAudioRef.current !== audio) return;
      mushafAudioRef.current = null;
      setLoadingMushafAyah(null);
      setPlayingMushafAyah(null);
      setMushafAudioError('কারী অডিও লোড করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।');
    };

    try {
      await audio.play();
      if (mushafAudioRef.current === audio) {
        setLoadingMushafAyah(null);
        setPlayingMushafAyah(ayahNumber);
      }
    } catch {
      if (mushafAudioRef.current === audio) {
        mushafAudioRef.current = null;
        setLoadingMushafAyah(null);
        setPlayingMushafAyah(null);
        setMushafAudioError('অডিও চালানো যায়নি। অনুগ্রহ করে ইন্টারনেট সংযোগ দেখে আবার চাপুন।');
      }
    }
  };

  const handleScriptStyleChange = (nextStyle: QuranScriptStyle) => {
    setScriptStyle(nextStyle);
    try {
      localStorage.setItem(SCRIPT_STYLE_STORAGE_KEY, nextStyle);
    } catch {
      // ignore storage failure
    }
  };

  const handleFontStepChange = (delta: -1 | 1) => {
    setArabicFontStep((prev) => {
      const next = Math.max(0, Math.min(ARABIC_FONT_SIZE_CLASSES.length - 1, prev + delta));
      try {
        localStorage.setItem(FONT_STEP_STORAGE_KEY, String(next));
      } catch {
        // ignore storage failure
      }
      return next;
    });
  };

  const applyEvaluation = (next: RecitationEvaluation | null) => {
    const prevUrl = lastUserAudioUrlRef.current;
    const nextUrl = next?.userAudioUrl ?? null;
    if (prevUrl && prevUrl !== nextUrl) {
      unregisterRecordedPcm16k(prevUrl);
      URL.revokeObjectURL(prevUrl);
    }
    lastUserAudioUrlRef.current = nextUrl;
    setEvaluation(next);
  };

  const activeStudent = useMemo(
    () => students.find((s) => s.id === activeStudentId) ?? students[0],
    [students, activeStudentId],
  );

  const surahMeta = useMemo(() => getSurahMeta(selectedSurahId), [selectedSurahId]);

  // Silently prepare on-device AI in the background whenever অফলাইন এআই মোড is active
  useEffect(() => {
    if (engineMode === 'quran-ai' && getQuranAiState().status !== 'ready') {
      void loadQuranAiModel().catch(() => {});
    }
  }, [engineMode]);

  const handleSelectEngineMode = (nextMode: RecitationEngineMode) => {
    if (isRecording || isEvaluating) return;
    evalSessionIdRef.current++;
    setEngineMode(nextMode);
    saveEngineMode(nextMode);
    setErrorMsg('');
    setSuggestOfflineAi(false);
    if (nextMode === 'quran-ai' && getQuranAiState().status !== 'ready') {
      void loadQuranAiModel().catch(() => {});
    }
  };

  // When entering Personal Khatam mode, automatically position Mushaf at the next unread ayahs
  const prevModeRef = useRef<'student' | 'khatam' | null>(null);
  useEffect(() => {
    if (mode === 'khatam' && prevModeRef.current !== 'khatam' && khatamState) {
      const next = getNextKhatamRange(
        khatamState.currentSurahId,
        khatamState.currentAyah,
        khatamState.hasStarted,
        5,
      );
      setSelectedPara(next.para);
      setSelectedSurahId(next.surahId);
      setAyahFrom(next.ayahFrom);
      setAyahTo(next.ayahTo);
      applyEvaluation(null);
      setSubmitted(false);
      setErrorMsg('');
    }
    prevModeRef.current = mode;
  }, [mode, khatamState]);

  // Apply practice preset triggered from Teacher Mode weak ayahs list
  useEffect(() => {
    if (!practicePreset) return;
    onSelectStudent(practicePreset.studentId);
    setSelectedSurahId(practicePreset.surahId);
    setAyahFrom(practicePreset.ayahFrom);
    setAyahTo(practicePreset.ayahTo);
    setSelectedPara(getJuzForSurahAyah(practicePreset.surahId, practicePreset.ayahFrom));
    if (practicePreset.sabakType) setSabakType(practicePreset.sabakType);
    applyEvaluation(null);
    setSubmitted(false);
    setErrorMsg('');
    onConsumePreset();
  }, [practicePreset, onSelectStudent, onConsumePreset]);

  // Load verified Uthmani text whenever selected Surah changes
  useEffect(() => {
    stopMushafAudio();
    setMushafAudioError('');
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
      stopMushafAudio();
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
    if (noiseFilterChainRef.current) {
      noiseFilterChainRef.current.disconnect();
      noiseFilterChainRef.current = null;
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
          audio: ENHANCED_MIC_CONSTRAINTS,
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
      const filterChain = buildNoiseFilterChain(ctx, source);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      filterChain.output.connect(analyser);
      noiseFilterChainRef.current = filterChain;
      audioCtxRef.current = ctx;
      usedWebAudioRef.current = true;
      setIsWebAudioActive(true);

      const data = new Uint8Array(analyser.fftSize);
      const SAMPLE_MS = 50;
      let ambientFloor = 0.012;

      audioSampleTimerRef.current = window.setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const centered = (data[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / data.length);

        // Adaptive noise floor ignores constant fan/AC background hum
        if (rms < ambientFloor * 1.85) {
          ambientFloor = ambientFloor * 0.92 + rms * 0.08;
        } else {
          ambientFloor = ambientFloor * 0.995 + rms * 0.005;
        }
        const dynamicThreshold = Math.max(0.018, ambientFloor * 2.15);
        const netVoice = Math.max(0, rms - ambientFloor * 0.85);
        const pct = Math.min(100, Math.round(netVoice * 460));
        setVoiceLevel(pct);

        if (rms >= dynamicThreshold) {
          hadVoiceActivityRef.current = true;
          activeVoiceMsRef.current += SAMPLE_MS;
          currentStretchMsRef.current += SAMPLE_MS;
          gapDipMsRef.current = 0;
          if (currentStretchMsRef.current > longestStretchMsRef.current) {
            longestStretchMsRef.current = currentStretchMsRef.current;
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

  // Auto-scroll live Arabic transcript box so latest spoken words stay in view
  useEffect(() => {
    if (liveTranscriptBoxRef.current) {
      liveTranscriptBoxRef.current.scrollTop = liveTranscriptBoxRef.current.scrollHeight;
    }
  }, [liveTranscript, liveInterimTranscript]);

  // Bring live typing card into view immediately when recording begins on mobile screens
  useEffect(() => {
    if (isRecording && liveCardRef.current) {
      liveCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isRecording]);

  // Cleanup audio stream on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (speechRestartTimerRef.current) window.clearTimeout(speechRestartTimerRef.current);
      if (speechNoResultTimerRef.current) window.clearTimeout(speechNoResultTimerRef.current);
      if (prewarmedAudioCtxRef.current) {
        prewarmedAudioCtxRef.current.close().catch(() => {});
        prewarmedAudioCtxRef.current = null;
      }
      stopWebAudioMonitor();
      stopQuranAudio();
      stopMushafAudio();
      companionStopFnRef.current?.();
      companionStopFnRef.current = null;
      if (liveWhisperSessionRef.current) {
        liveWhisperSessionRef.current.cancel();
        liveWhisperSessionRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (passiveRecorderRef.current && passiveRecorderRef.current.state !== 'inactive') {
        try {
          passiveRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (passiveStreamRef.current) {
        passiveStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (lastUserAudioUrlRef.current) {
        unregisterRecordedPcm16k(lastUserAudioUrlRef.current);
        URL.revokeObjectURL(lastUserAudioUrlRef.current);
        lastUserAudioUrlRef.current = null;
      }
    };
  }, []);

  const displayedAyahs: QuranAyah[] = useMemo(() => {
    if (!surahData) return [];
    const safeFrom = Math.max(1, Math.min(ayahFrom, surahMeta.totalVerses));
    const safeTo = Math.max(safeFrom, Math.min(ayahTo, surahMeta.totalVerses));
    return surahData.verses.filter((v) => v.number >= safeFrom && v.number <= safeTo);
  }, [surahData, ayahFrom, ayahTo, surahMeta.totalVerses]);

  // Real-time Tarteel-style live word highlighting in Mushaf while reciting in Normal Mode
  const liveMatchedWordKeys = useMemo(() => {
    const matched = new Set<string>();
    if (!isRecording || engineMode !== 'fast' || !liveTranscript.trim() || displayedAyahs.length === 0) {
      return matched;
    }

    const targets: Array<{ key: string; raw: string; norm: string }> = [];
    for (const ayah of displayedAyahs) {
      const words = ayah.text.trim().split(/\s+/).filter(Boolean);
      words.forEach((word, wIdx) => {
        targets.push({
          key: `${ayah.number}-${wIdx}`,
          raw: word,
          norm: normalizeArabicWord(word),
        });
      });
    }
    if (targets.length === 0) return matched;

    let spokenWords = splitArabicWords(liveTranscript);
    if (spokenWords.length === 0) return matched;

    // Tolerate optional leading Bismillah when starting at Ayah 1 (except Surah 1 & 9)
    if (ayahFrom === 1 && selectedSurahId !== 1 && selectedSurahId !== 9) {
      const bismillahNorm = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
      let bMatched = 0;
      for (let i = 0; i < Math.min(4, spokenWords.length); i++) {
        const sn = normalizeArabicWord(spokenWords[i]);
        if (sn === bismillahNorm[i] || (i === 0 && (sn === 'باسم' || sn === 'بسم'))) {
          bMatched++;
        } else {
          break;
        }
      }
      if (bMatched >= 2) {
        spokenWords = spokenWords.slice(bMatched);
      }
    }

    let cursor = 0;
    for (const spoken of spokenWords) {
      if (cursor >= targets.length) break;
      const sn = normalizeArabicWord(spoken);
      if (!sn) continue;
      const maxLookahead = Math.min(targets.length - 1, cursor + 4);
      for (let j = cursor; j <= maxLookahead; j++) {
        const target = targets[j];
        if (
          (target.norm && target.norm === sn) ||
          arabicWordSimilarity(target.raw, spoken) >= 0.78
        ) {
          matched.add(target.key);
          cursor = j + 1;
          break;
        }
      }
    }

    return matched;
  }, [isRecording, engineMode, liveTranscript, displayedAyahs, ayahFrom, selectedSurahId]);

  const handleParaChange = (paraNum: number) => {
    evalSessionIdRef.current++;
    stopMushafAudio();
    setMushafAudioError('');
    setSelectedPara(paraNum);
    const juz = getJuzMeta(paraNum);
    setSelectedSurahId(juz.startSurah);
    const firstSurah = getSurahMeta(juz.startSurah);
    const startAyah = juz.startAyah;
    const endAyah = Math.min(startAyah + 4, firstSurah.totalVerses);
    setAyahFrom(startAyah);
    setAyahTo(endAyah);
    applyEvaluation(null);
    setSubmitted(false);
  };

  const handleSurahChange = (surahId: number) => {
    evalSessionIdRef.current++;
    stopMushafAudio();
    setMushafAudioError('');
    setSelectedSurahId(surahId);
    const meta = getSurahMeta(surahId);
    setAyahFrom(1);
    setAyahTo(Math.min(5, meta.totalVerses));
    setSelectedPara(getJuzForSurahAyah(surahId, 1));
    applyEvaluation(null);
    setSubmitted(false);
  };

  const handleAyahFromChange = (val: number) => {
    evalSessionIdRef.current++;
    stopMushafAudio();
    setMushafAudioError('');
    const nextFrom = Math.max(1, Math.min(val, surahMeta.totalVerses));
    setAyahFrom(nextFrom);
    if (ayahTo < nextFrom) setAyahTo(nextFrom);
    setSelectedPara(getJuzForSurahAyah(selectedSurahId, nextFrom));
    applyEvaluation(null);
    setSubmitted(false);
  };

  const handleAyahToChange = (val: number) => {
    evalSessionIdRef.current++;
    stopMushafAudio();
    setMushafAudioError('');
    const nextTo = Math.max(ayahFrom, Math.min(val, surahMeta.totalVerses));
    setAyahTo(nextTo);
    applyEvaluation(null);
    setSubmitted(false);
  };

  const buildAudioPayloadForTranscript = async (
    audioBlob: Blob | null,
    transcriptText: string,
  ): Promise<{
    userAudioUrl?: string;
    userAudioDurationSec?: number;
    spokenWordRanges?: WordAudioRange[];
  }> => {
    if (!audioBlob || audioBlob.size <= 400) return {};
    try {
      const fullPcm16k = await decodeBlobTo16kMonoFloat32(audioBlob);
      if (fullPcm16k.length >= 1600) {
        const spokenWordRanges = alignSpokenWordsToPcmRanges(
          fullPcm16k,
          splitArabicWords(transcriptText),
        );
        const wavBlob = encodePcm16kToWavBlob(fullPcm16k);
        const audioUrl = URL.createObjectURL(wavBlob);
        registerRecordedPcm16k(audioUrl, fullPcm16k);
        return {
          userAudioUrl: audioUrl,
          userAudioDurationSec: Number((fullPcm16k.length / 16000).toFixed(1)),
          spokenWordRanges,
        };
      }
    } catch {
      // Fallback cleanly to direct blob URL playback if Web Audio decode isn't supported
    }
    return {
      userAudioUrl: URL.createObjectURL(audioBlob),
    };
  };

  const startPassiveDesktopRecorder = async () => {
    if (
      passiveRecorderActiveRef.current ||
      disableConcurrentAudioRef.current ||
      manualStopRef.current ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      return;
    }
    const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    if (isMobile) return;

    passiveRecorderActiveRef.current = true;
    passiveChunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: ENHANCED_MIC_CONSTRAINTS,
      });
      if (manualStopRef.current || disableConcurrentAudioRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        passiveRecorderActiveRef.current = false;
        return;
      }
      passiveStreamRef.current = stream;
      const preferredMime =
        MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : MediaRecorder.isTypeSupported('audio/mp4')
              ? 'audio/mp4'
              : '';
      const recorder = new MediaRecorder(
        stream,
        preferredMime ? { mimeType: preferredMime, audioBitsPerSecond: 32000 } : undefined,
      );
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          passiveChunksRef.current.push(ev.data);
        }
      };
      recorder.start(250);
      passiveRecorderRef.current = recorder;
    } catch {
      passiveRecorderActiveRef.current = false;
    }
  };

  const stopPassiveDesktopRecorder = (): Promise<Blob | null> => {
    const rec = passiveRecorderRef.current;
    const stream = passiveStreamRef.current;
    passiveRecorderRef.current = null;
    passiveStreamRef.current = null;
    passiveRecorderActiveRef.current = false;

    const cleanupStream = () => {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };

    if (!rec || rec.state === 'inactive') {
      cleanupStream();
      return Promise.resolve(null);
    }

    return new Promise<Blob | null>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        cleanupStream();
        const mime = rec.mimeType || 'audio/webm';
        const blob =
          passiveChunksRef.current.length > 0
            ? new Blob(passiveChunksRef.current, { type: mime })
            : null;
        passiveChunksRef.current = [];
        resolve(blob);
      };
      const timer = window.setTimeout(done, 350);
      rec.onstop = done;
      try {
        rec.stop();
      } catch {
        done();
      }
    });
  };

  const runEvaluation = async (audioBlob: Blob | null, browserTranscript: string) => {
    if (displayedAyahs.length === 0) {
      setErrorMsg('আয়াত যাচাই করা যায়নি।');
      return;
    }

    const sessionId = ++evalSessionIdRef.current;
    const useOfflineAi = engineMode === 'quran-ai' || usedOfflineAiFallbackRef.current;
    setIsEvaluating(true);
    setErrorMsg('');
    setSuggestOfflineAi(false);

    const buildAcousticIfRecorded = (spokenWordCount: number, durationSec: number) =>
      recordingStartMsRef.current > 0
        ? buildAcousticAnalysis({
            durationSeconds: durationSec,
            activeVoiceSeconds: activeVoiceMsRef.current / 1000,
            longestStretchSeconds: longestStretchMsRef.current / 1000,
            usedWebAudio: usedWebAudioRef.current,
            spokenWordCount,
            targetAyahs: displayedAyahs,
          })
        : undefined;

    try {
      const cleanTranscript = browserTranscript.trim();
      const durationSec =
        recordingStartMsRef.current > 0
          ? Math.max(1, (Date.now() - recordingStartMsRef.current) / 1000)
          : Math.max(1, recordingSeconds);

      const allowLeadingBismillah =
        ayahFrom === 1 && selectedSurahId !== 1 && selectedSurahId !== 9;

      // Path 0: Manual Arabic text input (no mic recording)
      if (
        recordingStartMsRef.current === 0 &&
        cleanTranscript.length > 0 &&
        splitArabicWords(cleanTranscript).length > 0
      ) {
        const hasExplicitManualHarakat = /[\u064E-\u0650]/.test(cleanTranscript);
        const result = evaluateRecitationDeterministic(
          displayedAyahs,
          cleanTranscript,
          'offline',
          {
            checkHarakat: hasExplicitManualHarakat,
            allowLeadingBismillah,
          },
        );
        applyEvaluation(result);
        setSubmitted(false);
        setIsEvaluating(false);
        return;
      }

      // Path A: অফলাইন এআই মোড — 100% local on-device model (never calls /api/transcribe)
      if (useOfflineAi && audioBlob && audioBlob.size > 400 && !cleanTranscript) {
        try {
          const rawPcm16k = await decodeBlobTo16kMonoFloat32(audioBlob);
          if (sessionId !== evalSessionIdRef.current) return;
          const { trimmed: pcm16k } = trimSilencePcm16k(rawPcm16k);
          if (pcm16k.length < 1600) {
            setErrorMsg('কোনো তিলাওয়াত শোনা যায়নি। মাইকের কাছে স্পষ্ট কণ্ঠে আবার পড়ুন।');
            setIsEvaluating(false);
            return;
          }

          const quranAiArabic = (await transcribeWithQuranAiWorker(pcm16k)).trim();
          if (sessionId !== evalSessionIdRef.current) return;
          const quranAiWords = splitArabicWords(quranAiArabic);
          if (!quranAiArabic || quranAiWords.length === 0) {
            setErrorMsg('কোনো তিলাওয়াত শোনা যায়নি। মাইকের কাছে স্পষ্ট কণ্ঠে আবার পড়ুন।');
            setIsEvaluating(false);
            return;
          }

          const spokenWordRanges = alignSpokenWordsToPcmRanges(pcm16k, quranAiWords);
          const wavBlob = encodePcm16kToWavBlob(pcm16k);
          const audioUrl = URL.createObjectURL(wavBlob);
          registerRecordedPcm16k(audioUrl, pcm16k);

          const result = evaluateRecitationDeterministic(
            displayedAyahs,
            quranAiArabic,
            'quran-ai',
            {
              checkHarakat: true,
              spokenWordRanges,
              allowLeadingBismillah,
            },
          );
          result.userAudioUrl = audioUrl;
          result.userAudioDurationSec = Number((pcm16k.length / 16000).toFixed(1));
          result.acoustic = buildAcousticIfRecorded(quranAiWords.length, durationSec);
          applyEvaluation(result);
          setSubmitted(false);
          setIsEvaluating(false);
          return;
        } catch {
          if (sessionId !== evalSessionIdRef.current) return;
          setErrorMsg(
            'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
          );
          setIsEvaluating(false);
          return;
        }
      }

      // Path B: নরমাল মোড — 4-tier automatic fallback chain (Groq -> Wit.ai -> Cloudflare AI -> Browser / On-Device)
      if (!useOfflineAi && audioBlob && audioBlob.size > 400) {
        let trimmedPcm16k: Float32Array | null = null;
        try {
          const rawPcm16k = await decodeBlobTo16kMonoFloat32(audioBlob);
          if (sessionId !== evalSessionIdRef.current) return;
          const { trimmed } = trimSilencePcm16k(rawPcm16k);
          trimmedPcm16k = trimmed;
        } catch {
          trimmedPcm16k = null;
        }

        if (trimmedPcm16k && trimmedPcm16k.length < 1600) {
          if (!cleanTranscript || splitArabicWords(cleanTranscript).length === 0) {
            setErrorMsg('কোনো তিলাওয়াত শোনা যায়নি। মাইকের কাছে স্পষ্ট কণ্ঠে আবার পড়ুন।');
            setIsEvaluating(false);
            return;
          }
        }

        if (trimmedPcm16k && trimmedPcm16k.length >= 1600) {
          const wavBlob = encodePcm16kToWavBlob(trimmedPcm16k);
          const audioUrl = URL.createObjectURL(wavBlob);
          registerRecordedPcm16k(audioUrl, trimmedPcm16k);
          const audioDurationSec = Number((trimmedPcm16k.length / 16000).toFixed(1));

          const releaseAudioUrl = () => {
            unregisterRecordedPcm16k(audioUrl);
            URL.revokeObjectURL(audioUrl);
          };

          // Tiers 1–3: Server-side cloud transcription (/api/transcribe) when online
          if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            const cloudResult = await transcribeViaCloudApi(wavBlob, 15000);
            if (sessionId !== evalSessionIdRef.current) {
              releaseAudioUrl();
              return;
            }
            if (cloudResult && splitArabicWords(cloudResult.text).length > 0) {
              const cloudWords = splitArabicWords(cloudResult.text);
              const spokenWordRanges = alignSpokenWordsToPcmRanges(trimmedPcm16k, cloudWords);
              const result = evaluateRecitationDeterministic(
                displayedAyahs,
                cloudResult.text,
                'cloud',
                {
                  spokenWordRanges,
                  allowLeadingBismillah,
                },
              );
              result.userAudioUrl = audioUrl;
              result.userAudioDurationSec = audioDurationSec;
              result.acoustic = buildAcousticIfRecorded(cloudWords.length, durationSec);
              applyEvaluation(result);
              setSubmitted(false);
              setIsEvaluating(false);
              return;
            }
          }

          // Tier 4a: Use browser speech transcript if already captured
          if (cleanTranscript.length > 0 && splitArabicWords(cleanTranscript).length > 0) {
            const transcriptWords = splitArabicWords(cleanTranscript);
            const spokenWordRanges = alignSpokenWordsToPcmRanges(trimmedPcm16k, transcriptWords);
            const result = evaluateRecitationDeterministic(
              displayedAyahs,
              cleanTranscript,
              'offline',
              {
                spokenWordRanges,
                allowLeadingBismillah,
              },
            );
            result.userAudioUrl = audioUrl;
            result.userAudioDurationSec = audioDurationSec;
            result.acoustic = buildAcousticIfRecorded(transcriptWords.length, durationSec);
            applyEvaluation(result);
            setSubmitted(false);
            setIsEvaluating(false);
            return;
          }

          // Tier 4b: Silently run on-device AI worker on the already-recorded PCM so recitation is never lost
          try {
            const localArabic = (await transcribeWithQuranAiWorker(trimmedPcm16k)).trim();
            if (sessionId !== evalSessionIdRef.current) {
              releaseAudioUrl();
              return;
            }
            const localWords = splitArabicWords(localArabic);
            if (localArabic && localWords.length > 0) {
              const spokenWordRanges = alignSpokenWordsToPcmRanges(trimmedPcm16k, localWords);
              const result = evaluateRecitationDeterministic(
                displayedAyahs,
                localArabic,
                'quran-ai',
                {
                  checkHarakat: true,
                  spokenWordRanges,
                  allowLeadingBismillah,
                },
              );
              result.userAudioUrl = audioUrl;
              result.userAudioDurationSec = audioDurationSec;
              result.acoustic = buildAcousticIfRecorded(localWords.length, durationSec);
              applyEvaluation(result);
              setSubmitted(false);
              setIsEvaluating(false);
              return;
            }
            releaseAudioUrl();
            setErrorMsg('কোনো তিলাওয়াত শোনা যায়নি। মাইকের কাছে স্পষ্ট কণ্ঠে আবার পড়ুন।');
            setIsEvaluating(false);
            return;
          } catch {
            releaseAudioUrl();
            if (sessionId !== evalSessionIdRef.current) return;
            setErrorMsg(
              'এই মুহূর্তে তিলাওয়াত যাচাই করা যায়নি। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন অথবা নিচে আরবি লিখে যাচাই করুন।',
            );
            setSuggestOfflineAi(true);
            setShowManualInput(true);
            setIsEvaluating(false);
            return;
          }
        }
      }

      // Path C: Browser transcript fallback (when MediaRecorder wasn't supported)
      if (cleanTranscript.length > 0 && splitArabicWords(cleanTranscript).length > 0) {
        const audioPayload = await buildAudioPayloadForTranscript(audioBlob, cleanTranscript);
        if (sessionId !== evalSessionIdRef.current) return;
        const result = evaluateRecitationDeterministic(
          displayedAyahs,
          cleanTranscript,
          'offline',
          {
            spokenWordRanges: audioPayload.spokenWordRanges,
            allowLeadingBismillah,
          },
        );
        if (audioPayload.userAudioUrl) {
          result.userAudioUrl = audioPayload.userAudioUrl;
          result.userAudioDurationSec = audioPayload.userAudioDurationSec;
        }
        result.acoustic = buildAcousticIfRecorded(
          splitArabicWords(cleanTranscript).length,
          durationSec,
        );
        applyEvaluation(result);
        setSubmitted(false);
        setIsEvaluating(false);
        return;
      }

      // Clean non-technical fallback when no Arabic transcript was captured
      const errCode = speechErrorRef.current;
      if (errCode === 'audio-capture' || errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        setErrorMsg(
          'মাইক্রোফোনের অনুমতি দেওয়া হয়নি। অনুগ্রহ করে মাইকের অনুমতি দিন অথবা নিচে আরবি লিখে যাচাই করুন।',
        );
      } else if (hadVoiceActivityRef.current || activeVoiceMsRef.current >= 400) {
        setErrorMsg(
          'এই মুহূর্তে ভয়েস শনাক্ত করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন অথবা নিচে আরবি লিখে যাচাই করুন।',
        );
        setSuggestOfflineAi(true);
      } else {
        setErrorMsg('কোনো তিলাওয়াত শোনা যায়নি। মাইকের কাছে স্পষ্ট কণ্ঠে আবার পড়ুন।');
      }
      setShowManualInput(true);
    } catch {
      if (sessionId !== evalSessionIdRef.current) return;
      if (useOfflineAi) {
        setErrorMsg(
          'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
        );
      } else {
        setErrorMsg(
          'এই মুহূর্তে তিলাওয়াত যাচাই করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন অথবা নিচে আরবি লিখে যাচাই করুন।',
        );
        setSuggestOfflineAi(true);
      }
      setShowManualInput(true);
    } finally {
      if (sessionId === evalSessionIdRef.current) {
        setIsEvaluating(false);
      }
    }
  };

  const startMediaRecorderFallback = async (): Promise<'ok' | 'denied' | 'unsupported'> => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      return 'unsupported';
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      return 'ok';
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: ENHANCED_MIC_CONSTRAINTS,
      });
      if (manualStopRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return 'unsupported';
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
      setLiveCaptureMode('recorder');
      void startWebAudioMonitor(stream);
      setIsRecording(true);
      if (!timerRef.current) {
        timerRef.current = window.setInterval(() => {
          setRecordingSeconds((s) => s + 1);
        }, 1000);
      }
      return 'ok';
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === 'NotAllowedError' ||
          err.name === 'PermissionDeniedError' ||
          err.name === 'NotFoundError')
      ) {
        return 'denied';
      }
      return 'unsupported';
    }
  };

  const startWhisperLiveCapture = async (
    precreatedCtx?: AudioContext | null,
  ): Promise<boolean> => {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    const isMobileDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: ENHANCED_MIC_CONSTRAINTS,
      });
      if (manualStopRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        precreatedCtx?.close().catch(() => {});
        return false;
      }
      mediaStreamRef.current = stream;

      let whisperConfirmed = '';
      let whisperInterim = '';
      let speechWords: string[] = [];
      let confirmedSpeechWordOffset = 0;
      const flushSpeechOffsets: number[] = [];

      const renderLiveHybridText = () => {
        if (manualStopRef.current) return;
        const speechTail = speechWords.slice(confirmedSpeechWordOffset).join(' ').trim();
        const interimToShow = speechTail || whisperInterim;
        const combined = [whisperConfirmed, interimToShow].filter(Boolean).join(' ');
        if (combined || !transcriptRef.current) {
          transcriptRef.current = combined;
          setLiveConfirmedTranscript(whisperConfirmed);
          setLiveInterimTranscript(interimToShow);
          setLiveTranscript(combined);
        }
      };

      // Companion SpeechRecognition provides instant (~150ms) word-by-word typing on desktop
      // while Whisper processes Harakat accurately in the background.
      // Skipped on mobile because Android/iOS OS only allow one active mic stream at a time.
      let companionStopped = isMobileDevice;
      let companionRec: SpeechRecognitionLike | null = null;
      let companionAccumulated = '';

      const stopCompanionRec = () => {
        if (companionStopped) return;
        companionStopped = true;
        if (companionRec) {
          try {
            companionRec.abort?.();
          } catch {
            // ignore
          }
          companionRec = null;
        }
      };
      companionStopFnRef.current = stopCompanionRec;

      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.onmute = () => {
          stopCompanionRec();
        };
      }

      const session = new QuranWhisperLiveSession(
        (progress) => {
          setLiveChunkStats({
            completed: progress.completedChunks,
            pending: progress.pendingChunks,
          });
          const totalEnqueued = progress.completedChunks + progress.pendingChunks;
          while (flushSpeechOffsets.length < totalEnqueued) {
            flushSpeechOffsets.push(speechWords.length);
          }
          if (progress.completedChunks > 0) {
            confirmedSpeechWordOffset =
              flushSpeechOffsets[progress.completedChunks - 1] ?? speechWords.length;
          }
          whisperConfirmed = progress.confirmedTranscript;
          whisperInterim = progress.interimTranscript;
          renderLiveHybridText();
        },
        () => {
          // If companion SpeechRecognition silenced the hardware mic, drop companion only
          stopCompanionRec();
        },
      );

      await session.start(stream, precreatedCtx);
      prewarmedAudioCtxRef.current = null;
      liveWhisperSessionRef.current = session;
      setLiveCaptureMode('whisper');
      void startWebAudioMonitor(stream);
      setIsRecording(true);
      if (!timerRef.current) {
        timerRef.current = window.setInterval(() => {
          setRecordingSeconds((s) => s + 1);
        }, 1000);
      }

      // Launch parallel instant live-typing companion ONLY on desktop browsers
      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      };
      const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (SpeechRecCtor && !manualStopRef.current && !isMobileDevice) {
        const launchCompanion = () => {
          if (companionStopped || manualStopRef.current) return;
          try {
            const rec = new SpeechRecCtor();
            rec.lang = 'ar-SA';
            rec.continuous = true;
            rec.interimResults = true;
            let sessionLatest = '';

            rec.onresult = (event) => {
              if (companionStopped || manualStopRef.current) return;
              let sFinal = '';
              let sInterim = '';
              for (let i = 0; i < event.results.length; i++) {
                const chunk = event.results[i][0]?.transcript ?? '';
                if (event.results[i].isFinal) {
                  sFinal += `${chunk} `;
                } else {
                  sInterim += `${chunk} `;
                }
              }
              sessionLatest = `${sFinal}${sInterim}`.trim();
              const full = `${companionAccumulated}${sessionLatest}`.trim();
              speechWords = full ? full.split(/\s+/) : [];
              renderLiveHybridText();
            };

            rec.onerror = (ev) => {
              if (ev.error !== 'no-speech') {
                stopCompanionRec();
              }
            };

            rec.onend = () => {
              if (sessionLatest.trim()) {
                companionAccumulated = `${companionAccumulated}${sessionLatest.trim()} `;
              }
              if (!companionStopped && !manualStopRef.current) {
                try {
                  launchCompanion();
                } catch {
                  stopCompanionRec();
                }
              }
            };

            rec.start();
            companionRec = rec;
          } catch {
            stopCompanionRec();
          }
        };
        launchCompanion();
      }

      return true;
    } catch {
      companionStopFnRef.current?.();
      companionStopFnRef.current = null;
      precreatedCtx?.close().catch(() => {});
      prewarmedAudioCtxRef.current = null;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      return false;
    }
  };

  const startRecitation = async () => {
    stopQuranAudio();
    stopMushafAudio();
    if (speechRestartTimerRef.current) {
      window.clearTimeout(speechRestartTimerRef.current);
      speechRestartTimerRef.current = null;
    }
    if (speechNoResultTimerRef.current) {
      window.clearTimeout(speechNoResultTimerRef.current);
      speechNoResultTimerRef.current = null;
    }
    setErrorMsg('');
    applyEvaluation(null);
    setSubmitted(false);
    setLiveConfirmedTranscript('');
    setLiveInterimTranscript('');
    setLiveTranscript('');
    setLiveChunkStats({ completed: 0, pending: 0 });
    transcriptRef.current = '';
    audioChunksRef.current = [];
    setRecordingSeconds(0);
    setVoiceLevel(0);
    setIsWebAudioActive(false);
    speechErrorRef.current = null;
    hadSpeechResultRef.current = false;
    hadVoiceActivityRef.current = false;
    usedOfflineAiFallbackRef.current = false;
    evalSessionIdRef.current++;
    recordingStartMsRef.current = Date.now();
    activeVoiceMsRef.current = 0;
    currentStretchMsRef.current = 0;
    gapDipMsRef.current = 0;
    longestStretchMsRef.current = 0;
    usedWebAudioRef.current = false;
    manualStopRef.current = false;

    const isMobileDevice =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

    // Pre-unlock an AudioContext synchronously within the tap gesture for mobile Safari/Chrome
    const createPrewarmedAudioCtx = (): AudioContext | null => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        prewarmedAudioCtxRef.current = ctx;
        return ctx;
      } catch {
        return null;
      }
    };

    // 0. অফলাইন এআই মোড: record audio via single-stream MediaRecorder while local Wav2Vec2-CTC model prepares silently
    if (engineMode === 'quran-ai') {
      setSuggestOfflineAi(false);
      if (getQuranAiState().status !== 'ready') {
        void loadQuranAiModel().catch(() => {});
      }

      const recStatus = await startMediaRecorderFallback();
      if (recStatus === 'ok') return;

      setErrorMsg(
        'মাইক্রোফোনের অনুমতি দেওয়া হয়নি। অনুগ্রহ করে মাইকের অনুমতি দিন অথবা নিচে আরবি লিখে যাচাই করুন।',
      );
      setShowManualInput(true);
      return;
    }

    // 1. নরমাল মোড — PRIMARY: Honest acoustic-first Browser SpeechRecognition (ar-SA)
    //    NEVER opens a concurrent MediaRecorder / getUserMedia stream so mic contention & dropped words cannot happen.
    setSuggestOfflineAi(false);
    speechOnFinalEndRef.current = null;
    speechInstanceRunningRef.current = false;

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRecCtor) {
      try {
        setLiveCaptureMode('speech');
        let accumulatedFinal = '';
        let lastCommittedChunk = '';
        let switchedToFallback = false;
        let fastEmptyRestarts = 0;
        let sessionStartedAt = Date.now();

        const switchSpeechToCloudRecorderFallback = (
          errCode: string,
          activeRec?: SpeechRecognitionLike,
        ) => {
          if (switchedToFallback || manualStopRef.current) return;
          speechErrorRef.current = errCode;
          switchedToFallback = true;
          speechInstanceRunningRef.current = false;
          speechOnFinalEndRef.current = null;

          if (speechRestartTimerRef.current) {
            window.clearTimeout(speechRestartTimerRef.current);
            speechRestartTimerRef.current = null;
          }
          if (speechNoResultTimerRef.current) {
            window.clearTimeout(speechNoResultTimerRef.current);
            speechNoResultTimerRef.current = null;
          }
          recognitionRef.current = null;
          try {
            activeRec?.abort?.();
          } catch {
            // ignore
          }

          // Permission denied: inform user immediately without starting MediaRecorder
          if (errCode === 'not-allowed') {
            manualStopRef.current = true;
            setIsRecording(false);
            if (timerRef.current) {
              window.clearInterval(timerRef.current);
              timerRef.current = null;
            }
            setErrorMsg(
              'মাইক্রোফোনের অনুমতি দেওয়া হয়নি। অনুগ্রহ করে মাইকের অনুমতি দিন অথবা নিচে আরবি লিখে যাচাই করুন।',
            );
            setShowManualInput(true);
            return;
          }

          // Seamlessly switch to MediaRecorder -> /api/transcribe (Wit.ai -> Groq -> CF AI) -> local CTC fallback
          void startMediaRecorderFallback().then((recStatus) => {
            if (recStatus !== 'ok' && !manualStopRef.current) {
              manualStopRef.current = true;
              setIsRecording(false);
              if (timerRef.current) {
                window.clearInterval(timerRef.current);
                timerRef.current = null;
              }
              if (recStatus === 'denied') {
                setErrorMsg(
                  'মাইক্রোফোনের অনুমতি দেওয়া হয়নি। অনুগ্রহ করে মাইকের অনুমতি দিন অথবা নিচে আরবি লিখে যাচাই করুন।',
                );
              } else {
                setErrorMsg(
                  'এই ডিভাইসে ভয়েস শনাক্ত করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন অথবা নিচে আরবি লিখে যাচাই করুন।',
                );
                setSuggestOfflineAi(true);
              }
              setShowManualInput(true);
            }
          });
        };

        const launchRecognizer = () => {
          if (manualStopRef.current || switchedToFallback) return;
          sessionStartedAt = Date.now();
          const rec = new SpeechRecCtor();
          rec.lang = 'ar-SA';
          rec.continuous = !isMobileDevice;
          rec.interimResults = true;

          let sessionFinal = '';
          let sessionLatest = '';

          rec.onaudiostart = () => {
            setIsWebAudioActive(true);
            setVoiceLevel(18);
          };

          rec.onsoundstart = () => {
            hadVoiceActivityRef.current = true;
            setVoiceLevel(42);
          };

          rec.onspeechstart = () => {
            hadVoiceActivityRef.current = true;
            setVoiceLevel(68);
          };

          rec.onspeechend = () => {
            setVoiceLevel(20);
          };

          rec.onresult = (event) => {
            fastEmptyRestarts = 0;
            let interim = '';
            let currentFinal = '';
            for (let i = 0; i < event.results.length; i++) {
              const chunk = event.results[i][0]?.transcript ?? '';
              if (event.results[i].isFinal) {
                currentFinal += `${chunk} `;
              } else {
                interim += `${chunk} `;
              }
            }
            sessionFinal = currentFinal;
            const liveInterim = interim.trim();
            sessionLatest = `${currentFinal}${interim}`.trim();

            if (sessionLatest) {
              hadSpeechResultRef.current = true;
              hadVoiceActivityRef.current = true;
              setVoiceLevel(liveInterim ? 75 : 48);
            }

            const confirmed = appendDedupedSpeechChunk(
              accumulatedFinal,
              currentFinal,
              lastCommittedChunk,
              isMobileDevice,
            );
            const combined = liveInterim
              ? appendDedupedSpeechChunk(confirmed, liveInterim, lastCommittedChunk, isMobileDevice)
              : confirmed;

            if (combined || !transcriptRef.current) {
              transcriptRef.current = combined;
              setLiveConfirmedTranscript(confirmed);
              setLiveInterimTranscript(liveInterim);
              setLiveTranscript(combined);
            }
          };

          rec.onerror = (ev) => {
            if (ev.error === 'no-speech') {
              setVoiceLevel(14);
              return;
            }
            if (ev.error === 'not-allowed') {
              switchSpeechToCloudRecorderFallback('not-allowed', rec);
              return;
            }
            if (ev.error === 'aborted') {
              fastEmptyRestarts++;
              const maxAbortedRestarts = isMobileDevice ? 4 : 2;
              if (fastEmptyRestarts >= maxAbortedRestarts && !hadSpeechResultRef.current) {
                switchSpeechToCloudRecorderFallback('aborted', rec);
              }
              return;
            }
            if (
              ev.error === 'network' ||
              ev.error === 'service-not-allowed' ||
              ev.error === 'language-not-supported' ||
              ev.error === 'audio-capture'
            ) {
              switchSpeechToCloudRecorderFallback(ev.error, rec);
            }
          };

          rec.onend = () => {
            speechInstanceRunningRef.current = false;
            const committedChunk = sessionFinal.trim() || sessionLatest.trim();
            sessionFinal = '';
            sessionLatest = '';

            if (committedChunk) {
              fastEmptyRestarts = 0;
              accumulatedFinal = appendDedupedSpeechChunk(
                accumulatedFinal,
                committedChunk,
                lastCommittedChunk,
                isMobileDevice,
              );
              lastCommittedChunk = committedChunk;
              transcriptRef.current = accumulatedFinal;
              setLiveConfirmedTranscript(accumulatedFinal);
              setLiveInterimTranscript('');
              setLiveTranscript(accumulatedFinal);
            } else if (Date.now() - sessionStartedAt < 800) {
              fastEmptyRestarts++;
            }

            // If the user already pressed Stop, commit is now complete -> notify finalize immediately!
            if (manualStopRef.current) {
              const onFinalEnd = speechOnFinalEndRef.current;
              speechOnFinalEndRef.current = null;
              onFinalEnd?.();
              return;
            }

            if (switchedToFallback) return;

            const maxFastRestarts = isMobileDevice ? 5 : 3;
            if (fastEmptyRestarts >= maxFastRestarts && !hadSpeechResultRef.current) {
              switchSpeechToCloudRecorderFallback(
                speechErrorRef.current || 'service-not-allowed',
                rec,
              );
              return;
            }

            if (isMobileDevice) {
              if (speechRestartTimerRef.current) {
                window.clearTimeout(speechRestartTimerRef.current);
              }
              speechRestartTimerRef.current = window.setTimeout(() => {
                speechRestartTimerRef.current = null;
                if (manualStopRef.current || switchedToFallback) return;
                try {
                  launchRecognizer();
                } catch {
                  switchSpeechToCloudRecorderFallback('service-not-allowed', rec);
                }
              }, 50);
            } else {
              try {
                launchRecognizer();
              } catch {
                switchSpeechToCloudRecorderFallback('service-not-allowed', rec);
              }
            }
          };

          rec.start();
          speechInstanceRunningRef.current = true;
          recognitionRef.current = rec;
        };

        launchRecognizer();
        setIsRecording(true);
        timerRef.current = window.setInterval(() => {
          setRecordingSeconds((s) => s + 1);
        }, 1000);
        return;
      } catch {
        // Fall through to MediaRecorder + cloud/local fallback if SpeechRecognition constructor fails
      }
    }

    // 2. Fallback ONLY when Browser SpeechRecognition is unavailable:
    //    Single-stream MediaRecorder -> 16kHz WAV -> /api/transcribe (Wit.ai -> Groq -> CF AI) -> local CTC fallback
    const fallbackRecStatus = await startMediaRecorderFallback();
    if (fallbackRecStatus === 'ok') {
      return;
    }
    if (fallbackRecStatus === 'denied') {
      setErrorMsg(
        'মাইক্রোফোনের অনুমতি দেওয়া হয়নি। অনুগ্রহ করে মাইকের অনুমতি দিন অথবা নিচে আরবি লিখে যাচাই করুন।',
      );
      setShowManualInput(true);
      return;
    }

    setErrorMsg(
      'এই ডিভাইসে মাইক্রোফোন চালু করা যায়নি। অনুগ্রহ করে মাইকের অনুমতি দিন অথবা নিচে আরবি লিখে যাচাই করুন।',
    );
    setShowManualInput(true);
  };

  const stopRecitation = () => {
    setIsRecording(false);
    manualStopRef.current = true;
    if (speechRestartTimerRef.current) {
      window.clearTimeout(speechRestartTimerRef.current);
      speechRestartTimerRef.current = null;
    }
    if (speechNoResultTimerRef.current) {
      window.clearTimeout(speechNoResultTimerRef.current);
      speechNoResultTimerRef.current = null;
    }
    companionStopFnRef.current?.();
    companionStopFnRef.current = null;
    stopWebAudioMonitor();
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    // Live background-chunked Quran Whisper session: only the final tail remains to finalize!
    const liveSession = liveWhisperSessionRef.current;
    if (liveSession) {
      liveWhisperSessionRef.current = null;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      setIsEvaluating(true);
      setErrorMsg('');
      void liveSession
        .stopAndFinalizeWithAudio()
        .then(({ transcript: finalTranscript, pcm16k, chunkSegments }) => {
          const cleaned = finalTranscript.trim();
          if (!cleaned) {
            setErrorMsg('কোনো তিলাওয়াত শোনা যায়নি। মাইকের কাছে স্পষ্ট কণ্ঠে আবার পড়ুন।');
            setIsEvaluating(false);
            return;
          }
          const durationSec =
            recordingStartMsRef.current > 0
              ? Math.max(1, (Date.now() - recordingStartMsRef.current) / 1000)
              : Math.max(1, recordingSeconds);
          const hasAudio = pcm16k.length >= 1600;
          const spokenWordRanges = hasAudio
            ? alignSpokenWordsToPcmRanges(pcm16k, splitArabicWords(cleaned), chunkSegments)
            : undefined;
          const result = evaluateRecitationDeterministic(
            displayedAyahs,
            cleaned,
            'whisper-harakat',
            {
              checkHarakat: true,
              spokenWordRanges,
              allowLeadingBismillah:
                ayahFrom === 1 && selectedSurahId !== 1 && selectedSurahId !== 9,
            },
          );
          if (hasAudio) {
            const wavBlob = encodePcm16kToWavBlob(pcm16k);
            const audioUrl = URL.createObjectURL(wavBlob);
            registerRecordedPcm16k(audioUrl, pcm16k);
            result.userAudioUrl = audioUrl;
            result.userAudioDurationSec = Number((pcm16k.length / 16000).toFixed(1));
          }
          if (recordingStartMsRef.current > 0) {
            result.acoustic = buildAcousticAnalysis({
              durationSeconds: durationSec,
              activeVoiceSeconds: activeVoiceMsRef.current / 1000,
              longestStretchSeconds: longestStretchMsRef.current / 1000,
              usedWebAudio: usedWebAudioRef.current,
              spokenWordCount: splitArabicWords(cleaned).length,
              targetAyahs: displayedAyahs,
            });
          }
          applyEvaluation(result);
          setSubmitted(false);
          setIsEvaluating(false);
        })
        .catch(() => {
          setErrorMsg(
            'এই মুহূর্তে অফলাইন এআই মোডে যাচাই করা যায়নি। আবার চেষ্টা করুন অথবা নরমাল মোড ব্যবহার করুন।',
          );
          setIsEvaluating(false);
        });
      return;
    }

    const activeRec = recognitionRef.current;
    if (activeRec) {
      let finished = false;
      const finalize = () => {
        if (finished) return;
        finished = true;
        speechOnFinalEndRef.current = null;
        recognitionRef.current = null;
        void runEvaluation(null, transcriptRef.current);
      };

      if (!speechInstanceRunningRef.current) {
        finalize();
        return;
      }

      const safetyTimer = window.setTimeout(finalize, 1200);
      speechOnFinalEndRef.current = () => {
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

    void stopPassiveDesktopRecorder();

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
        void runEvaluation(blob, transcriptRef.current);
      };
      recorder.stop();
    } else {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      void runEvaluation(null, transcriptRef.current);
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

  const handleQuickAddStudent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoggedIn && onRequireLogin) {
      onRequireLogin('ছাত্রের নাম যুক্ত ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
      return;
    }
    const trimmed = quickStudentName.trim();
    if (!trimmed) return;
    onAddStudent({
      name: trimmed,
      jamaat: 'হিফজ',
      currentPara: selectedPara,
      completedParas: 0,
    });
    setQuickStudentName('');
  };

  const handleSubmitSabak = () => {
    if (!evaluation || submitted) return;
    if (isKhatamMode || personalMode) {
      if (!isLoggedIn && onRequireLogin) {
        onRequireLogin('আপনার তিলাওয়াত ও অগ্রগতি সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
        return;
      }
      onLogKhatamSession?.({
        para: selectedPara,
        surahId: selectedSurahId,
        surahNameBn: surahMeta.nameBn,
        ayahFrom,
        ayahTo,
        score: evaluation.score,
        mistakesCount: evaluation.mistakesCount,
        source: 'recitation',
      });
      setSubmitted(true);
      return;
    }
    if (!isLoggedIn && onRequireLogin) {
      onRequireLogin('সবক জমা ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
      return;
    }
    if (!activeStudent) {
      setErrorMsg('সবক জমা দিতে উপরে ছাত্রের নাম যুক্ত করুন অথবা উস্তাদ ট্যাব থেকে ছাত্র যোগ করুন।');
      return;
    }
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

  const handleCompleteKhatamChunk = () => {
    if (!isKhatamMode) return;
    if (!isLoggedIn && onRequireLogin) {
      onRequireLogin('আপনার খতম অগ্রগতি সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
      return;
    }
    onLogKhatamSession?.({
      para: selectedPara,
      surahId: selectedSurahId,
      surahNameBn: surahMeta.nameBn,
      ayahFrom,
      ayahTo,
      score: evaluation?.score,
      mistakesCount: evaluation?.mistakesCount,
      source: evaluation ? 'recitation' : 'manual',
    });
    if (evaluation) {
      setSubmitted(true);
    }
    const next = getNextKhatamRange(selectedSurahId, ayahTo, true, 5);
    setSelectedPara(next.para);
    setSelectedSurahId(next.surahId);
    setAyahFrom(next.ayahFrom);
    setAyahTo(next.ayahTo);
    applyEvaluation(null);
    setSubmitted(false);
    setLiveConfirmedTranscript('');
    setLiveInterimTranscript('');
    setLiveTranscript('');
  };

  const handleJumpToKhatamRange = (
    para: number,
    surahId: number,
    fromAyah: number,
    toAyah: number,
  ) => {
    stopQuranAudio();
    stopMushafAudio();
    setMushafAudioError('');
    setSelectedPara(para);
    setSelectedSurahId(surahId);
    setAyahFrom(fromAyah);
    setAyahTo(toAyah);
    applyEvaluation(null);
    setSubmitted(false);
    setErrorMsg('');
  };

  const handleRetry = () => {
    stopQuranAudio();
    stopMushafAudio();
    applyEvaluation(null);
    setSubmitted(false);
    setLiveConfirmedTranscript('');
    setLiveInterimTranscript('');
    setLiveTranscript('');
    setErrorMsg('');
  };

  // Student progress stats (or Personal Khatam records mapped for chart reuse)
  const khatamChartRecords = useMemo<SabakRecord[]>(() => {
    if (!khatamState) return [];
    return khatamState.history
      .filter((h) => typeof h.score === 'number')
      .map((h) => ({
        id: h.id,
        date: h.date,
        timestamp: h.timestamp,
        studentId: 'khatam-self',
        studentName: khatamState.readerName || 'আমি',
        para: h.para,
        surahId: h.surahId,
        surahNameBn: h.surahNameBn,
        ayahFrom: h.ayahFrom,
        ayahTo: h.ayahTo,
        sabakType: 'sabak',
        score: h.score ?? 100,
        mistakesCount: h.mistakesCount ?? 0,
        weakAyahs: [],
      }));
  }, [khatamState]);

  const studentStreak = useMemo(
    () => (activeStudent ? calculateStreak(records, activeStudent.id) : 0),
    [records, activeStudent],
  );
  const weeklyDays = useMemo(
    () => (activeStudent ? calculateWeeklyActiveDays(records, activeStudent.id) : 0),
    [records, activeStudent],
  );
  const studentRecordsSorted = useMemo(() => {
    if (!activeStudent) return [];
    return records
      .filter((r) => r.studentId === activeStudent.id)
      .slice()
      .sort((a, b) => {
        const ta = Date.parse(a.timestamp);
        const tb = Date.parse(b.timestamp);
        if (Number.isFinite(ta) && Number.isFinite(tb) && tb !== ta) {
          return tb - ta;
        }
        return 0;
      });
  }, [records, activeStudent]);

  const studentRecentRecords = useMemo(
    () => studentRecordsSorted.slice(0, 5),
    [studentRecordsSorted],
  );

  const lastOverallSabak = useMemo(() => {
    if (hideMadrasaFeatures) {
      if (!isLoggedIn || !khatamState?.hasStarted) return null;
      return {
        surahId: khatamState.currentSurahId,
        surahNameBn: getSurahMeta(khatamState.currentSurahId).nameBn,
        ayahFrom: Math.max(1, khatamState.currentAyah),
        ayahTo: Math.max(1, khatamState.currentAyah),
      };
    }
    return studentRecordsSorted[0] ?? null;
  }, [hideMadrasaFeatures, isLoggedIn, khatamState, studentRecordsSorted]);

  const lastSurahSabak = useMemo(() => {
    if (hideMadrasaFeatures) {
      if (!isLoggedIn || !khatamState?.hasStarted) return null;
      if (khatamState.currentSurahId > selectedSurahId) {
        return {
          surahId: selectedSurahId,
          surahNameBn: surahMeta.nameBn,
          ayahFrom: 1,
          ayahTo: surahMeta.totalVerses,
        };
      }
      if (khatamState.currentSurahId === selectedSurahId && khatamState.currentAyah > 0) {
        return {
          surahId: selectedSurahId,
          surahNameBn: surahMeta.nameBn,
          ayahFrom: 1,
          ayahTo: khatamState.currentAyah,
        };
      }
      return null;
    }
    return studentRecordsSorted.find((r) => r.surahId === selectedSurahId) ?? null;
  }, [hideMadrasaFeatures, isLoggedIn, khatamState, selectedSurahId, surahMeta, studentRecordsSorted]);

  const lastJuzSabak = useMemo(() => {
    if (hideMadrasaFeatures) {
      if (!isLoggedIn || !khatamState?.hasStarted) return null;
      if (
        isSurahAyahRangeInJuz(
          selectedPara,
          khatamState.currentSurahId,
          1,
          Math.max(1, khatamState.currentAyah),
        )
      ) {
        return {
          surahId: khatamState.currentSurahId,
          surahNameBn: getSurahMeta(khatamState.currentSurahId).nameBn,
          ayahFrom: 1,
          ayahTo: Math.max(1, khatamState.currentAyah),
        };
      }
      const juzMeta = getJuzMeta(selectedPara);
      if (khatamState.currentSurahId > juzMeta.endSurah) {
        return {
          surahId: juzMeta.endSurah,
          surahNameBn: getSurahMeta(juzMeta.endSurah).nameBn,
          ayahFrom: 1,
          ayahTo: juzMeta.endAyah,
        };
      }
      return null;
    }
    return (
      studentRecordsSorted.find((r) =>
        isSurahAyahRangeInJuz(selectedPara, r.surahId, r.ayahFrom, r.ayahTo),
      ) ?? null
    );
  }, [hideMadrasaFeatures, isLoggedIn, khatamState, selectedPara, studentRecordsSorted]);

  const surahProgress = useMemo(
    () =>
      lastSurahSabak
        ? getSurahCompletionFromSabak(selectedSurahId, lastSurahSabak.ayahTo)
        : { completedAyahs: 0, totalAyahs: surahMeta.totalVerses, percent: 0 },
    [lastSurahSabak, selectedSurahId, surahMeta.totalVerses],
  );

  const juzProgress = useMemo(
    () =>
      lastJuzSabak
        ? getJuzCompletionFromSabak(selectedPara, lastJuzSabak.surahId, lastJuzSabak.ayahTo)
        : { completedAyahs: 0, totalAyahs: getJuzTotalAyahs(selectedPara), percent: 0 },
    [lastJuzSabak, selectedPara],
  );

  const activeProgress = progressScope === 'surah' ? surahProgress : juzProgress;
  const activeSabakForScope = progressScope === 'surah' ? lastSurahSabak : lastJuzSabak;
  const selectedJuzMeta = useMemo(() => getJuzMeta(selectedPara), [selectedPara]);
  const activeScopeTitle =
    progressScope === 'surah'
      ? surahMeta.nameBn
      : `পারা ${toBnDigits(selectedPara)} (${selectedJuzMeta.nameBn})`;

  const formattedTimer = `${toBnDigits(String(Math.floor(recordingSeconds / 60)).padStart(2, '0'))}:${toBnDigits(String(recordingSeconds % 60).padStart(2, '0'))}`;

  return (
    <div className="space-y-5">
      {/* Top Row: Personal Khatam Tracker (in Khatam tab) OR Madrasa Student Selector + Streak */}
      {isKhatamMode && khatamState ? (
        <PersonalKhatamPanel
          khatam={khatamState}
          isLoggedIn={isLoggedIn}
          onRequireLogin={onRequireLogin}
          onCelebrateMilestone={onCelebrateMilestone}
          onJumpToRange={handleJumpToKhatamRange}
          onUpdateGoal={(gMode, daily, weekly) =>
            onUpdateKhatamGoal?.(gMode, daily, weekly)
          }
          onUpdateReaderName={(name) => onUpdateKhatamReaderName?.(name)}
          onUpdateManualPosition={(sId, ay) =>
            onUpdateKhatamManualPosition?.(sId, ay)
          }
          onResetKhatam={() => onResetKhatam?.()}
        />
      ) : !personalMode ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-5 flex flex-col justify-between gap-3 transition-all duration-200">
            {students.length > 0 ? (
              <>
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
              </>
            ) : (
              <form onSubmit={handleQuickAddStudent} className="space-y-2">
                <label
                  htmlFor="quick-student-name"
                  className="block text-xs font-semibold text-[#476357]"
                >
                  ছাত্রের নাম যুক্ত করুন (সবক জমা রাখতে)
                </label>
                <div className="flex gap-2">
                  <input
                    id="quick-student-name"
                    type="text"
                    value={quickStudentName}
                    onChange={(e) => setQuickStudentName(e.target.value)}
                    placeholder="ছাত্রের নাম লিখুন..."
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-sm text-[#11261E] focus:outline-none focus:border-[#0B3D2E]"
                  />
                  <button
                    type="submit"
                    className="min-h-[44px] px-4 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs sm:text-sm font-semibold shrink-0 cursor-pointer transition-all duration-200"
                  >
                    যুক্ত করুন
                  </button>
                </div>
                <p className="text-[11px] text-[#556E63]">
                  নাম ছাড়াই সরাসরি তিলাওয়াত অনুশীলন করা যাবে
                </p>
              </form>
            )}
          </div>

          {/* Daily Streak & Weekly Progress Bar */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4 items-center transition-all duration-200">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#FCF6E6] border border-[#EADCB6] flex items-center justify-center text-[#B88A2E] shrink-0">
                <Flame className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div>
                <p className="text-xs font-medium text-[#4C665B]">দৈনিক ধারাবাহিকতা</p>
                <p className="text-xl sm:text-2xl font-bold text-[#0B3D2E] tabular-nums">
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
      ) : null}

      {/* Main Two-Column Workspace on Desktop, Ergonomic Reading-First Order on Mobile */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start">
        {/* Left Column on Desktop (contents on mobile for seamless card ordering) */}
        <div className="contents lg:block lg:col-span-5 lg:space-y-4">
          {/* 1. Sabak Type Picker (Shown in Madrasa Student mode only; hidden in Personal & Khatam modes) */}
          {!hideMadrasaFeatures && (
            <div className="order-1 lg:order-none bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-5 transition-all duration-200">
              <p className="text-xs font-semibold text-[#476357] mb-2">সবকের ধরন বেছে নিন</p>
              <div className="grid grid-cols-3 gap-2">
                {(['sabak', 'sabqi', 'manzil'] as SabakType[]).map((type) => {
                  const active = sabakType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setSabakType(type)}
                      className={`min-h-[54px] sm:min-h-[58px] px-2 py-2 rounded-xl border text-center transition-all duration-200 cursor-pointer flex flex-col items-center justify-center ${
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
          )}

          {/* 2. Para / Surah / Ayah Range Picker */}
          <div className="order-2 lg:order-none bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-5 space-y-3 transition-all duration-200">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EEF3F0]">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-[#0B3D2E]">
                <span className="w-5 h-5 rounded-full bg-[#0B3D2E] text-[#E8C56E] text-[11px] font-bold inline-flex items-center justify-center">
                  ১
                </span>
                <span>সূরা ও আয়াত বাছাই</span>
              </span>
            </div>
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

            {/* Visual Surah / Juz Progress Bar based on Last Recorded Sabak */}
            <div className="pt-3.5 border-t border-[#E8F0EC] space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#476357]">
                    বর্তমান অগ্রগতি · <span className="text-[#0B3D2E]">{activeScopeTitle}</span>
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div
                    className="inline-flex rounded-xl bg-[#F0F5F2] p-1 border border-[#D4E2DB]"
                    role="group"
                    aria-label="অগ্রগতির ধরন"
                  >
                    <button
                      type="button"
                      onClick={() => setProgressScope('surah')}
                      aria-pressed={progressScope === 'surah'}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        progressScope === 'surah'
                          ? 'bg-[#0B3D2E] text-white'
                          : 'text-[#476357] hover:text-[#0B3D2E]'
                      }`}
                    >
                      সূরা
                    </button>
                    <button
                      type="button"
                      onClick={() => setProgressScope('juz')}
                      aria-pressed={progressScope === 'juz'}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        progressScope === 'juz'
                          ? 'bg-[#0B3D2E] text-white'
                          : 'text-[#476357] hover:text-[#0B3D2E]'
                      }`}
                    >
                      পারা
                    </button>
                  </div>

                  <span className="text-sm font-bold text-[#0B3D2E] tabular-nums min-w-[3ch] text-right">
                    {toBnDigits(activeProgress.percent)}%
                  </span>
                </div>
              </div>

              <div
                className="w-full h-3 rounded-full bg-[#EAF1ED] overflow-hidden"
                role="progressbar"
                aria-valuenow={activeProgress.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${activeScopeTitle} সম্পন্ন হওয়ার অগ্রগতি`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    activeProgress.percent >= 100 ? 'bg-[#15803D]' : 'bg-[#0B3D2E]'
                  }`}
                  style={{ width: `${activeProgress.percent}%` }}
                />
              </div>

              <p className="text-[11px] text-[#556E63] leading-relaxed tabular-nums">
                {activeSabakForScope ? (
                  <>
                    {hideMadrasaFeatures ? 'সর্বশেষ তিলাওয়াত' : 'সর্বশেষ সবক'}:{' '}
                    {activeSabakForScope.surahNameBn} (
                    {toBnDigits(activeSabakForScope.ayahFrom)}–
                    {toBnDigits(activeSabakForScope.ayahTo)} আয়াত) ·{' '}
                    {toBnDigits(activeProgress.completedAyahs)}/
                    {toBnDigits(activeProgress.totalAyahs)} আয়াত
                  </>
                ) : lastOverallSabak ? (
                  <>
                    এই {progressScope === 'surah' ? 'সূরায়' : 'পারায়'} এখনো{' '}
                    {hideMadrasaFeatures ? 'তিলাওয়াত সেভ হয়নি' : 'সবক জমা হয়নি'} ·{' '}
                    {hideMadrasaFeatures ? 'সর্বশেষ তিলাওয়াত' : 'সর্বশেষ সবক'}:{' '}
                    {lastOverallSabak.surahNameBn} (
                    {toBnDigits(lastOverallSabak.ayahFrom)}–
                    {toBnDigits(lastOverallSabak.ayahTo)} আয়াত)
                  </>
                ) : (
                  <>
                    এখনো কোনো {hideMadrasaFeatures ? 'তিলাওয়াত সেভ হয়নি' : 'সবক জমা হয়নি'} · মোট{' '}
                    {toBnDigits(activeProgress.totalAyahs)} আয়াত
                  </>
                )}
              </p>
            </div>
          </div>

          {/* 3. Live Typing Box (Top during recording!) + Harakat Mode Toggle + Big Red Mic Button */}
          <div className="order-4 lg:order-none bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 text-center transition-all duration-200">
            {!isRecording && (
              <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#EEF3F0] text-left">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-[#0B3D2E]">
                  <span className="w-5 h-5 rounded-full bg-[#0B3D2E] text-[#E8C56E] text-[11px] font-bold inline-flex items-center justify-center">
                    ২
                  </span>
                  <span>তিলাওয়াত শুরু করুন</span>
                </span>
              </div>
            )}
            {/* Live Surah + Spoken Arabic Display while reciting — rendered directly beneath Mushaf for instant mobile visibility */}
            {(isRecording || (isEvaluating && Boolean(liveTranscript))) && (
              <div
                ref={liveCardRef}
                aria-live="polite"
                className="mb-4 rounded-xl bg-[#F4F8F5] border border-[#CAD9D1] overflow-hidden text-left shadow-2xs"
              >
                <div className="px-3 py-2 bg-[#E9F2ED] border-b border-[#D4E2DB] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#991B1B]">
                    <span
                      className={`w-2 h-2 rounded-full bg-[#C62828] ${
                        isRecording ? 'animate-pulse' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span>{isRecording ? 'লাইভ তিলাওয়াত' : 'যাচাই হচ্ছে...'}</span>
                  </span>
                  <span className="font-semibold text-[#0B3D2E] tabular-nums">
                    {surahMeta.nameBn} ({surahMeta.nameAr}) · আয়াত {toBnDigits(ayahFrom)}–
                    {toBnDigits(ayahTo)}
                  </span>
                </div>
                <div
                  ref={liveTranscriptBoxRef}
                  className="p-3.5 max-h-48 overflow-y-auto"
                >
                  {liveConfirmedTranscript || liveInterimTranscript || liveTranscript ? (
                    <p
                      dir="rtl"
                      className="font-quran text-2xl sm:text-[26px] text-right leading-[2.2]"
                    >
                      {liveConfirmedTranscript && (
                        <span className="text-[#0B3D2E]">{liveConfirmedTranscript} </span>
                      )}
                      {liveInterimTranscript && (
                        <span className="text-[#15803D] underline decoration-dotted decoration-[#15803D]/60 underline-offset-8">
                          {liveInterimTranscript}
                        </span>
                      )}
                      {!liveConfirmedTranscript && !liveInterimTranscript && liveTranscript && (
                        <span className="text-[#0B3D2E]">{liveTranscript}</span>
                      )}
                      {isRecording && (
                        <span
                          aria-hidden="true"
                          className="inline-block w-0.5 h-6 bg-[#C62828] align-middle mr-1 animate-pulse"
                        />
                      )}
                    </p>
                  ) : (
                    <p className="text-xs sm:text-sm text-[#4C665B] text-center py-2 leading-relaxed">
                      {engineMode === 'quran-ai'
                        ? 'অফলাইন এআই মোডে তিলাওয়াত শোনা হচ্ছে — শেষ করে লাল বাটনে চাপ দিন।'
                        : liveCaptureMode === 'recorder'
                          ? 'তিলাওয়াত শোনা হচ্ছে — শেষ করে লাল বাটনে চাপ দিন।'
                          : liveCaptureMode === 'whisper'
                            ? 'শুনছি... স্পষ্ট কণ্ঠে তিলাওয়াত করুন, আরবি লেখা এখানে উঠতে থাকবে।'
                            : 'শুনছি... আপনি যা বলছেন তা লাইভ এখানে আরবিতে লেখা উঠবে।'}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Sleek 2-Mode Segmented Toggle */}
            {!isRecording && (
              <div
                className="mb-4 p-1 rounded-xl bg-[#EEF4F0] border border-[#D8E5DE] grid grid-cols-2 gap-1"
                role="radiogroup"
                aria-label="তিলাওয়াত যাচাই মোড"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={engineMode === 'fast'}
                  disabled={isRecording || isEvaluating}
                  onClick={() => handleSelectEngineMode('fast')}
                  className={`min-h-[48px] px-3 py-1.5 rounded-lg text-center transition-all duration-200 cursor-pointer disabled:opacity-60 flex flex-col items-center justify-center ${
                    engineMode === 'fast'
                      ? 'bg-[#0B3D2E] text-white shadow-xs'
                      : 'text-[#17352A] hover:bg-white/70'
                  }`}
                >
                  <span className="text-xs sm:text-sm font-bold leading-tight">নরমাল মোড</span>
                  <span
                    className={`text-[11px] mt-0.5 leading-tight ${
                      engineMode === 'fast' ? 'text-[#E8D7A8]' : 'text-[#556E63]'
                    }`}
                  >
                    দ্রুত যাচাই
                  </span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={engineMode === 'quran-ai'}
                  disabled={isRecording || isEvaluating}
                  onClick={() => handleSelectEngineMode('quran-ai')}
                  className={`min-h-[48px] px-3 py-1.5 rounded-lg text-center transition-all duration-200 cursor-pointer disabled:opacity-60 flex flex-col items-center justify-center ${
                    engineMode === 'quran-ai'
                      ? 'bg-[#0B3D2E] text-white shadow-xs'
                      : 'text-[#17352A] hover:bg-white/70'
                  }`}
                >
                  <span className="text-xs sm:text-sm font-bold leading-tight">
                    অফলাইন এআই মোড
                  </span>
                  <span
                    className={`text-[11px] mt-0.5 leading-tight ${
                      engineMode === 'quran-ai' ? 'text-[#E8D7A8]' : 'text-[#556E63]'
                    }`}
                  >
                    উন্নত যাচাই
                  </span>
                </button>
              </div>
            )}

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
                className={`relative z-10 rounded-full flex flex-col items-center justify-center text-white font-bold shadow-md transition-transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                  isRecording
                    ? 'w-16 h-16 sm:w-24 sm:h-24 bg-[#991B1B] ring-4 ring-[#FCA5A5]'
                    : 'w-24 h-24 sm:w-28 sm:h-28 bg-[#C62828] hover:bg-[#B71C1C]'
                }`}
                aria-label={isRecording ? 'তিলাওয়াত থামান' : 'তিলাওয়াত শুরু করো'}
              >
                {isEvaluating ? (
                  <Loader2 className="w-8 h-8 sm:w-9 sm:h-9 animate-spin" />
                ) : isRecording ? (
                  <Square className="w-6 h-6 sm:w-8 sm:h-8 fill-white" />
                ) : (
                  <Mic className="w-10 h-10" />
                )}
              </button>
            </div>

            <div className="mt-3">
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

            {/* Error state */}
            {errorMsg && (
              <div
                role="alert"
                className="mt-3 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs sm:text-sm space-y-2 text-left"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
                {engineMode === 'quran-ai' && (
                  <button
                    type="button"
                    onClick={() => handleSelectEngineMode('fast')}
                    className="min-h-[36px] px-3 py-1 rounded-lg border border-[#FCA5A5] bg-white hover:bg-[#FEF2F2] text-[#991B1B] text-xs font-semibold cursor-pointer"
                  >
                    নরমাল মোডে যান
                  </button>
                )}
                {engineMode === 'fast' && suggestOfflineAi && (
                  <button
                    type="button"
                    onClick={() => handleSelectEngineMode('quran-ai')}
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs font-semibold cursor-pointer"
                  >
                    অফলাইন এআই মোডে যান
                  </button>
                )}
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

        {/* Right Column on Desktop (contents on mobile for seamless card ordering) */}
        <div className="contents lg:block lg:col-span-7 lg:space-y-5">
          {/* Verified Uthmani Quran Text Card */}
          <section
            aria-label="পবিত্র কুরআনের আয়াত"
            className="order-3 lg:order-none bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] overflow-hidden transition-all duration-200"
          >
            {/* Surah Header + Script Style / Font Size / Hifz Toggle Controls */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-[#0B3D2E] text-white islamic-pattern-subtle border-b border-[#C99A3B]/45 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs text-[#E8D7A8]">
                  পারা {toBnDigits(selectedPara)}
                  {!hideMadrasaFeatures && ` · ${SABAK_TYPE_LABELS[sabakType].label}`} · আয়াত{' '}
                  {toBnDigits(ayahFrom)}–{toBnDigits(ayahTo)}
                </p>
                <h2 className="text-base sm:text-xl font-bold text-white mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span>{surahMeta.nameBn}</span>
                  <span className="font-quran text-xl sm:text-2xl text-[#E8C56E] font-normal">
                    {surahMeta.nameAr}
                  </span>
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {/* Script Style Toggle: উসমানী vs নূরানী ধাঁচ */}
                <div
                  className="inline-flex items-center rounded-xl bg-white/10 border border-white/20 p-0.5"
                  role="group"
                  aria-label="কুরআনের ফন্ট ধাঁচ"
                >
                  <button
                    type="button"
                    aria-pressed={scriptStyle === 'uthmani'}
                    onClick={() => handleScriptStyleChange('uthmani')}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      scriptStyle === 'uthmani'
                        ? 'bg-[#C99A3B] text-[#0B3D2E]'
                        : 'text-white/85 hover:text-white'
                    }`}
                  >
                    উসমানী
                  </button>
                  <button
                    type="button"
                    aria-pressed={scriptStyle === 'nurani'}
                    onClick={() => handleScriptStyleChange('nurani')}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      scriptStyle === 'nurani'
                        ? 'bg-[#C99A3B] text-[#0B3D2E]'
                        : 'text-white/85 hover:text-white'
                    }`}
                  >
                    নূরানী ধাঁচ
                  </button>
                </div>

                {/* Arabic Font Size Controls (অ- / অ+) */}
                <div
                  className="inline-flex items-center rounded-xl bg-white/10 border border-white/20 p-0.5"
                  role="group"
                  aria-label="আরবি লেখার আকার"
                >
                  <button
                    type="button"
                    disabled={arabicFontStep <= 0}
                    onClick={() => handleFontStepChange(-1)}
                    aria-label="আরবি ফন্ট ছোট করুন"
                    title="আরবি লেখা ছোট করুন"
                    className="min-h-[34px] min-w-[34px] px-2 rounded-lg text-xs font-bold text-white hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    অ-
                  </button>
                  <button
                    type="button"
                    disabled={arabicFontStep >= ARABIC_FONT_SIZE_CLASSES.length - 1}
                    onClick={() => handleFontStepChange(1)}
                    aria-label="আরবি ফন্ট বড় করুন"
                    title="আরবি লেখা বড় করুন"
                    className="min-h-[34px] min-w-[34px] px-2 rounded-lg text-xs font-bold text-white hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    অ+
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setHideTextForHifz((h) => {
                      const next = !h;
                      if (next) stopMushafAudio();
                      return next;
                    });
                  }}
                  className="min-h-[38px] sm:min-h-[38px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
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
            </div>

            {/* Ayah List */}
            <div className="p-3.5 sm:p-6">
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
                <div className="space-y-3.5 sm:space-y-4">
                  {mushafAudioError && (
                    <div
                      role="alert"
                      className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs font-medium flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{mushafAudioError}</span>
                    </div>
                  )}

                  {/* Show Bismillah when starting at Ayah 1 (except Surah 1 where Ayah 1 is Bismillah, and Surah 9) */}
                  {ayahFrom === 1 && selectedSurahId !== 1 && selectedSurahId !== 9 && (
                    <div
                      dir="rtl"
                      className={`${scriptStyle === 'nurani' ? 'font-quran-nurani' : 'font-quran'} text-2xl sm:text-3xl text-center text-[#0B3D2E] pb-3 border-b border-[#EDF3EF]`}
                    >
                      {BISMILLAH_UTHMANI}
                    </div>
                  )}

                  <div className="divide-y divide-[#EEF3F0]">
                    {displayedAyahs.map((ayah) => {
                      const isThisPlaying = playingMushafAyah === ayah.number;
                      const isThisLoading = loadingMushafAyah === ayah.number;
                      const fontClass =
                        scriptStyle === 'nurani' ? 'font-quran-nurani' : 'font-quran';
                      const fontSizeClass =
                        ARABIC_FONT_SIZE_CLASSES[arabicFontStep] ?? ARABIC_FONT_SIZE_CLASSES[1];

                      return (
                        <div key={ayah.number} className="py-3 sm:py-3.5 first:pt-1 last:pb-1">
                          <div className="flex items-start justify-between gap-2.5 sm:gap-3">
                            <div className="flex flex-col items-start gap-1.5 pt-1.5 shrink-0">
                              <span className="text-[11px] sm:text-xs font-semibold text-[#7A8F86] tabular-nums">
                                {toBnDigits(ayah.number)}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleToggleMushafAyahAudio(ayah.number)}
                                aria-label={
                                  isThisPlaying
                                    ? `আয়াত ${toBnDigits(ayah.number)} থামান`
                                    : `আয়াত ${toBnDigits(ayah.number)} শুনুন`
                                }
                                className={`min-h-[34px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                                  isThisPlaying
                                    ? 'bg-[#0B3D2E] text-white border-[#0B3D2E]'
                                    : isThisLoading
                                      ? 'bg-[#F4F8F5] text-[#0B3D2E] border-[#CAD9D1]'
                                      : 'bg-[#F7FAF8] hover:bg-[#E7F0EB] text-[#0B3D2E] border-[#CAD9D1]'
                                }`}
                              >
                                {isThisLoading ? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                    <span>লোড...</span>
                                  </>
                                ) : isThisPlaying ? (
                                  <>
                                    <Square className="w-2.5 h-2.5 fill-current shrink-0" />
                                    <span>থামান</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                                    <span>শুনুন</span>
                                  </>
                                )}
                              </button>
                            </div>

                            <p
                              dir="rtl"
                              className={`${fontClass} ${fontSizeClass} text-[#0E241C] text-right flex-1 min-w-0`}
                            >
                              {isRecording && engineMode === 'fast'
                                ? ayah.text
                                    .trim()
                                    .split(/\s+/)
                                    .filter(Boolean)
                                    .map((word, wIdx) => {
                                      const isLiveMatched = liveMatchedWordKeys.has(
                                        `${ayah.number}-${wIdx}`,
                                      );
                                      return (
                                        <span key={`${ayah.number}-w-${wIdx}`}>
                                          <span
                                            className={
                                              isLiveMatched
                                                ? 'bg-[#15803D]/15 text-[#0B3D2E] rounded px-0.5 transition-colors duration-150'
                                                : 'transition-colors duration-150'
                                            }
                                          >
                                            {word}
                                          </span>{' '}
                                        </span>
                                      );
                                    })
                                : `${ayah.text} `}
                              <span className="text-[#B88A2E] text-[0.82em] select-none">
                                ﴿{toArabicDigits(ayah.number)}﴾
                              </span>
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            {/* One-Click Save & Advance Bar in Personal Khatam Mode */}
            {isKhatamMode && !loadingSurah && !surahError && displayedAyahs.length > 0 && (
              <div className="px-3.5 sm:px-6 py-3 bg-[#F4F8F5] border-t border-[#DDE7E2] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                <p className="text-xs text-[#476357] tabular-nums">
                  পড়া শেষ হলে সেভ করে পরের আয়াত লোড করুন ({surahMeta.nameBn}{' '}
                  {toBnDigits(ayahFrom)}–{toBnDigits(ayahTo)})
                </p>
                <button
                  type="button"
                  onClick={handleCompleteKhatamChunk}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>পড়া হয়েছে · সেভ ও পরবর্তী অংশ</span>
                </button>
              </div>
            )}
          </section>

          {/* Instant Evaluation Result Card */}
          {evaluation && (
            <div className="order-5 lg:order-none">
              <RecitationResultCard
                surahId={selectedSurahId}
                surahNameBn={surahMeta.nameBn}
                ayahFrom={ayahFrom}
                ayahTo={ayahTo}
                studentName={
                  hideMadrasaFeatures
                    ? isLoggedIn
                      ? khatamState?.readerName || undefined
                      : undefined
                    : activeStudent?.name
                }
                madrasaName={hideMadrasaFeatures ? undefined : madrasaName}
                sabakTypeLabel={!hideMadrasaFeatures ? SABAK_TYPE_LABELS[sabakType].label : undefined}
                evaluation={evaluation}
                submitted={submitted}
                onRetry={handleRetry}
                onSubmit={handleSubmitSabak}
                submitButtonLabel={
                  isKhatamMode
                    ? 'খতম অগ্রগতিতে সেভ করুন'
                    : personalMode
                      ? 'খতম ও অনুশীলন লগে সেভ করুন'
                      : 'সবক জমা দাও'
                }
                submittedButtonLabel={
                  isKhatamMode
                    ? 'খতম অগ্রগতি সেভ হয়েছে'
                    : personalMode
                      ? 'সেভ হয়েছে'
                      : 'সবক জমা হয়েছে'
                }
              />
            </div>
          )}

          {/* Weekly Progress Chart (Recharts) */}
          {(!hideMadrasaFeatures || isLoggedIn) && (
            <div className="order-6 lg:order-none">
              <WeeklyProgressChart
                records={hideMadrasaFeatures ? khatamChartRecords : records}
                studentId={hideMadrasaFeatures ? 'khatam-self' : activeStudent?.id}
                studentName={
                  hideMadrasaFeatures ? khatamState?.readerName || undefined : activeStudent?.name
                }
              />
            </div>
          )}

          {/* Recent History: Personal Khatam Logs (when logged in) OR Active Student Sabak Register */}
          {hideMadrasaFeatures ? (
            isLoggedIn &&
            khatamState &&
            khatamState.history.length > 0 && (
              <section className="order-7 lg:order-none bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 transition-all duration-200">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-[#0B3D2E]">
                    সাম্প্রতিক খতম তিলাওয়াত ইতিহাস
                  </h3>
                  <span className="text-xs text-[#556E63] tabular-nums">
                    সর্বশেষ {toBnDigits(Math.min(5, khatamState.history.length))}টি
                  </span>
                </div>
                <div className="divide-y divide-[#EEF3F0]">
                  {khatamState.history.slice(0, 5).map((entry) => (
                    <div
                      key={entry.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#11261E] truncate">
                          {entry.surahNameBn} ({toBnDigits(entry.ayahFrom)}–
                          {toBnDigits(entry.ayahTo)} আয়াত)
                        </p>
                        <p className="text-xs text-[#556E63] tabular-nums">
                          {formatBnDate(entry.date)} · পারা {toBnDigits(entry.para)} ·{' '}
                          {toBnDigits(entry.ayahCount)} আয়াত
                          {entry.source === 'manual' ? ' · ম্যানুয়াল আপডেট' : ''}
                        </p>
                      </div>
                      {typeof entry.score === 'number' ? (
                        <div
                          className={`font-bold text-base tabular-nums shrink-0 ${
                            entry.score < 70
                              ? 'text-[#C62828]'
                              : entry.score >= 85
                                ? 'text-[#15803D]'
                                : 'text-[#B88A2E]'
                          }`}
                        >
                          {toBnDigits(entry.score)}/১০০
                        </div>
                      ) : (
                        <span className="text-xs font-semibold text-[#15803D] shrink-0">
                          সম্পন্ন
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )
          ) : (
            studentRecentRecords.length > 0 && (
              <section className="order-7 lg:order-none bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 transition-all duration-200">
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
            )
          )}
        </div>
      </div>
    </div>
  );
}
