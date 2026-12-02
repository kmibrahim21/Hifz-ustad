import { useEffect, useRef } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { StreakMilestone } from '../utils/khatamStreak';
import { toBnDigits } from '../utils/bangla';

interface StreakCelebrationProps {
  milestone: StreakMilestone | null;
  triggerId: number;
  onDismiss: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  decay: number;
  gravity: number;
  drag: number;
  rotation: number;
  rotationSpeed: number;
  shape: 'ribbon' | 'diamond' | 'spark';
  delayMs: number;
}

const CELEBRATION_COLORS = [
  '#C99A3B', // primary gold
  '#E8C56E', // champagne gold
  '#0B3D2E', // deep emerald
  '#15803D', // vibrant emerald
  '#F3E3B4', // soft parchment gold
  '#34D399', // soft mint accent
];

function createConfettiParticles(width: number, height: number): Particle[] {
  const particles: Particle[] = [];
  const count = width < 640 ? 44 : 64;
  const origins = [
    { x: width * 0.25, y: Math.min(height * 0.22, 160), angleBase: -Math.PI * 0.32 },
    { x: width * 0.5, y: Math.min(height * 0.16, 130), angleBase: -Math.PI * 0.5 },
    { x: width * 0.75, y: Math.min(height * 0.22, 160), angleBase: -Math.PI * 0.68 },
  ];

  for (let i = 0; i < count; i++) {
    const origin = origins[i % origins.length];
    const spread = (Math.random() - 0.5) * 1.15;
    const angle = origin.angleBase + spread;
    const speed = 2.4 + Math.random() * 4.2;

    particles.push({
      x: origin.x + (Math.random() - 0.5) * 32,
      y: origin.y + (Math.random() - 0.5) * 16,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.2,
      size: 4.5 + Math.random() * 4.5,
      color: CELEBRATION_COLORS[i % CELEBRATION_COLORS.length],
      alpha: 0.92,
      decay: 0.0055 + Math.random() * 0.0035,
      gravity: 0.085 + Math.random() * 0.03,
      drag: 0.986,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.14,
      shape: i % 4 === 0 ? 'diamond' : 'ribbon',
      delayMs: Math.random() * 240,
    });
  }

  return particles;
}

function createFireworkParticles(width: number, height: number): Particle[] {
  const particles: Particle[] = [];
  const bursts = [
    { x: width * 0.28, y: Math.min(height * 0.24, 190), delayMs: 0, count: 28 },
    { x: width * 0.72, y: Math.min(height * 0.22, 175), delayMs: 360, count: 28 },
    { x: width * 0.5, y: Math.min(height * 0.18, 150), delayMs: 740, count: 34 },
  ];

  for (const burst of bursts) {
    for (let i = 0; i < burst.count; i++) {
      const angle = (Math.PI * 2 * i) / burst.count + (Math.random() - 0.5) * 0.16;
      const speed = 1.8 + Math.random() * 3.8;
      const isSpark = i % 3 !== 0;

      particles.push({
        x: burst.x,
        y: burst.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: isSpark ? 2.4 + Math.random() * 2.2 : 5 + Math.random() * 3.5,
        color: CELEBRATION_COLORS[(i + Math.floor(burst.delayMs / 100)) % CELEBRATION_COLORS.length],
        alpha: 0.95,
        decay: isSpark ? 0.009 + Math.random() * 0.005 : 0.006 + Math.random() * 0.003,
        gravity: isSpark ? 0.045 : 0.075,
        drag: 0.972,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.12,
        shape: isSpark ? 'spark' : 'diamond',
        delayMs: burst.delayMs + Math.random() * 60,
      });
    }
  }

  return particles;
}

export function StreakCelebration({
  milestone,
  triggerId,
  onDismiss,
}: StreakCelebrationProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!milestone || triggerId <= 0) return;

    const autoDismissTimer = window.setTimeout(() => {
      onDismiss();
    }, milestone === 30 ? 6000 : 5200);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      return () => window.clearTimeout(autoDismissTimer);
    }

    const canvas = canvasRef.current;
    if (!canvas) {
      return () => window.clearTimeout(autoDismissTimer);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return () => window.clearTimeout(autoDismissTimer);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles =
      milestone === 30
        ? createFireworkParticles(width, height)
        : createConfettiParticles(width, height);

    const startTime = performance.now();
    let rafId = 0;

    const renderFrame = (now: number) => {
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, width, height);

      let aliveCount = 0;

      for (const p of particles) {
        if (elapsed < p.delayMs) {
          aliveCount++;
          continue;
        }
        if (p.alpha <= 0.01) continue;

        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.rotationSpeed;
        p.alpha -= p.decay;

        if (p.alpha <= 0.01 || p.y > height + 24) continue;
        aliveCount++;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;

        if (p.shape === 'spark') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'diamond') {
          const s = p.size * 0.72;
          ctx.beginPath();
          ctx.moveTo(0, -s);
          ctx.lineTo(s * 0.72, 0);
          ctx.lineTo(0, s);
          ctx.lineTo(-s * 0.72, 0);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(-p.size * 0.6, -p.size * 0.28, p.size * 1.2, p.size * 0.56);
        }

        ctx.restore();
      }

      if (aliveCount > 0 && elapsed < 4200) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.clearTimeout(autoDismissTimer);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, width, height);
    };
  }, [milestone, triggerId, onDismiss]);

  if (!milestone || triggerId <= 0) return null;

  const isThirtyDay = milestone === 30;

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 z-50 w-full h-full pointer-events-none"
      />

      <div
        role="status"
        aria-live="polite"
        className="fixed top-18 sm:top-20 inset-x-0 z-50 flex justify-center px-3.5 pointer-events-none"
      >
        <div className="pointer-events-auto max-w-md w-full rounded-2xl bg-[#0B3D2E] text-white border border-[#C99A3B]/65 shadow-xl px-4 py-3 flex items-center justify-between gap-3 animate-modal-enter">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#C99A3B]/20 border border-[#C99A3B]/55 text-[#E8C56E] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-[#F3E3B4] leading-snug">
                {isThirtyDay
                  ? `সুবহানাল্লাহ! টানা ${toBnDigits(30)} দিনের মাইলফলক`
                  : `মাশাআল্লাহ! টানা ${toBnDigits(7)} দিনের তিলাওয়াত ধারা`}
              </p>
              <p className="text-[11px] sm:text-xs text-emerald-100/90 leading-snug mt-0.5">
                {isThirtyDay
                  ? 'টানা এক মাস নিয়মিত কুরআন তিলাওয়াত ধরে রাখার জন্য মোবারকবাদ।'
                  : 'টানা এক সপ্তাহ নিয়মিত কুরআন তিলাওয়াত করেছেন—আল্লাহ কবুল করুন।'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="উদযাপন বার্তা বন্ধ করুন"
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-emerald-100 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </>
  );
}
