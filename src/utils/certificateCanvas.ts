import type { RecitationEvaluation } from '../types/hifz';
import { formatBnDate, getLocalDateKey, toBnDigits } from './bangla';

export interface CertificateCardInput {
  madrasaName?: string;
  studentName?: string;
  surahNameBn: string;
  surahNameAr?: string;
  ayahFrom?: number;
  ayahTo?: number;
  sabakTypeLabel?: string;
  evaluation: RecitationEvaluation;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  filled: boolean,
) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = filled ? '#C99A3B' : '#DFE7E2';
  ctx.fill();
  if (!filled) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#C5D3CC';
    ctx.stroke();
  }
}

function wrapCenteredLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    if (last && !last.endsWith('…')) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(1, last.length - 1))}…`;
    }
  }
  return lines;
}

function getEncouragingRemark(score: number, fallbackFeedback: string): string {
  const trimmed = fallbackFeedback.trim();
  if (trimmed) return trimmed;
  if (score >= 90) return 'মাশাআল্লাহ! চমৎকার ও নির্ভুল তিলাওয়াত হয়েছে।';
  if (score >= 75) return 'জাযাকাল্লাহু খাইরান! খুব সুন্দর তিলাওয়াত হয়েছে।';
  if (score >= 60) return 'ভালো চেষ্টা! আরেকটু দোহরালে তিলাওয়াত আরও মজবুত হবে।';
  return 'চেষ্টা চালিয়ে যান, নিয়মিত দোহরালে ইনশাআল্লাহ দ্রুত উন্নতি হবে।';
}

export async function generateCertificatePngBlob(
  input: CertificateCardInput,
): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas is unavailable.');
  }

  try {
    await document.fonts?.ready;
  } catch {
    // Proceed cleanly even if FontFaceSet check fails
  }

  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  const sansFont = "'Hind Siliguri', system-ui, -apple-system, sans-serif";
  const quranFont = "'Amiri Quran', 'Scheherazade New', serif";

  // 1. Parchment Background
  ctx.fillStyle = '#FAFBF9';
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative gold grid dots inside parchment
  ctx.fillStyle = 'rgba(201, 154, 59, 0.08)';
  for (let gx = 60; gx < width - 40; gx += 36) {
    for (let gy = 300; gy < height - 130; gy += 36) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Emerald Header Band
  const headerHeight = 250;
  ctx.fillStyle = '#0B3D2E';
  ctx.fillRect(0, 0, width, headerHeight);

  // Subtle header dots
  ctx.fillStyle = 'rgba(232, 197, 110, 0.12)';
  for (let gx = 28; gx < width; gx += 28) {
    for (let gy = 24; gy < headerHeight; gy += 28) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Gold Header Trim
  ctx.fillStyle = '#C99A3B';
  ctx.fillRect(0, headerHeight - 6, width, 6);

  // Outer & Inner Islamic Border Frames
  ctx.strokeStyle = '#C99A3B';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 28, 28, width - 56, height - 56, 26);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(201, 154, 59, 0.45)';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 42, 42, width - 84, height - 84, 18);
  ctx.stroke();

  // Header Typography
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const cleanMadrasa = input.madrasaName?.trim();
  if (cleanMadrasa) {
    ctx.fillStyle = '#E8C56E';
    ctx.font = `600 28px ${sansFont}`;
    ctx.fillText(cleanMadrasa, width / 2, 92, width - 140);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 46px ${sansFont}`;
    ctx.fillText('হিফজ এআই উস্তাদ', width / 2, 152, width - 140);

    ctx.fillStyle = '#E8D7A8';
    ctx.font = `500 22px ${sansFont}`;
    ctx.fillText('কুরআন তিলাওয়াত মূল্যায়ন রিপোর্ট কার্ড', width / 2, 204, width - 140);
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 50px ${sansFont}`;
    ctx.fillText('হিফজ এআই উস্তাদ', width / 2, 118, width - 140);

    ctx.fillStyle = '#E8C56E';
    ctx.font = `500 25px ${sansFont}`;
    ctx.fillText('কুরআন তিলাওয়াত মূল্যায়ন রিপোর্ট কার্ড', width / 2, 178, width - 140);
  }

  // 3. Student Name & Date Card
  drawRoundedRect(ctx, 84, 294, width - 168, 128, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#DDE7E2';
  ctx.lineWidth = 2;
  ctx.stroke();

  const displayStudent = input.studentName?.trim() || 'তিলাওয়াতকারী';
  const dateText = formatBnDate(getLocalDateKey());

  ctx.textAlign = 'left';
  ctx.fillStyle = '#556E63';
  ctx.font = `600 21px ${sansFont}`;
  ctx.fillText('শিক্ষার্থী / তিলাওয়াতকারী', 120, 336);

  ctx.fillStyle = '#0B3D2E';
  ctx.font = `700 34px ${sansFont}`;
  ctx.fillText(displayStudent, 120, 382, 500);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#556E63';
  ctx.font = `600 21px ${sansFont}`;
  ctx.fillText('তারিখ', width - 120, 336);

  ctx.fillStyle = '#11261E';
  ctx.font = `600 28px ${sansFont}`;
  ctx.fillText(dateText, width - 120, 382, 340);

  // 4. Surah, Ayah Range & Sabak Type
  ctx.textAlign = 'center';
  if (input.surahNameAr) {
    ctx.fillStyle = '#B88A2E';
    ctx.font = `400 44px ${quranFont}`;
    ctx.fillText(input.surahNameAr, width / 2, 486, width - 160);
  }

  const surahY = input.surahNameAr ? 548 : 514;
  ctx.fillStyle = '#0B3D2E';
  ctx.font = `700 40px ${sansFont}`;
  ctx.fillText(input.surahNameBn, width / 2, surahY, width - 160);

  const rangeParts: string[] = [];
  if (typeof input.ayahFrom === 'number' && typeof input.ayahTo === 'number') {
    rangeParts.push(
      input.ayahFrom === input.ayahTo
        ? `আয়াত ${toBnDigits(input.ayahFrom)}`
        : `আয়াত ${toBnDigits(input.ayahFrom)}–${toBnDigits(input.ayahTo)}`,
    );
  }
  if (input.sabakTypeLabel) {
    rangeParts.push(input.sabakTypeLabel);
  }
  if (rangeParts.length > 0) {
    ctx.fillStyle = '#476357';
    ctx.font = `600 26px ${sansFont}`;
    ctx.fillText(rangeParts.join('  ·  '), width / 2, surahY + 52, width - 160);
  }

  // 5. Centerpiece Score Badge
  const circleCx = width / 2;
  const circleCy = 768;
  const circleR = 132;

  // Outer gold halo
  ctx.beginPath();
  ctx.arc(circleCx, circleCy, circleR + 12, 0, Math.PI * 2);
  ctx.fillStyle = '#FCF6E6';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#C99A3B';
  ctx.stroke();

  // Inner circle
  ctx.beginPath();
  ctx.arc(circleCx, circleCy, circleR, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#0B3D2E';
  ctx.stroke();

  const scoreColor =
    input.evaluation.score >= 85
      ? '#15803D'
      : input.evaluation.score >= 70
        ? '#B88A2E'
        : '#C62828';

  ctx.fillStyle = scoreColor;
  ctx.font = `700 94px ${sansFont}`;
  ctx.fillText(toBnDigits(input.evaluation.score), circleCx, circleCy - 14);

  ctx.fillStyle = '#556E63';
  ctx.font = `600 30px ${sansFont}`;
  ctx.fillText('/ ১০০ নম্বর', circleCx, circleCy + 58);

  // 6. Five-Star Visual Row
  const starsY = 958;
  const starGap = 62;
  const startStarX = width / 2 - starGap * 2;
  for (let i = 1; i <= 5; i++) {
    drawFivePointStar(
      ctx,
      startStarX + (i - 1) * starGap,
      starsY,
      24,
      10.5,
      i <= input.evaluation.stars,
    );
  }

  // Word accuracy summary
  ctx.fillStyle = '#476357';
  ctx.font = `600 26px ${sansFont}`;
  ctx.fillText(
    `সঠিক শব্দ: ${toBnDigits(input.evaluation.correctWords)}/${toBnDigits(input.evaluation.totalWords)}   ·   ভুল: ${toBnDigits(input.evaluation.mistakesCount)}টি`,
    width / 2,
    1022,
    width - 140,
  );

  // 7. Encouraging Remark Box
  drawRoundedRect(ctx, 84, 1064, width - 168, 150, 20);
  ctx.fillStyle = '#F4F8F5';
  ctx.fill();
  ctx.strokeStyle = '#D4E2DB';
  ctx.lineWidth = 2;
  ctx.stroke();

  const remark = getEncouragingRemark(
    input.evaluation.score,
    input.evaluation.overallFeedbackBn,
  );
  ctx.fillStyle = '#17352A';
  ctx.font = `600 26px ${sansFont}`;
  const remarkLines = wrapCenteredLines(ctx, remark, width - 230, 3);
  const lineHeight = 38;
  const totalBlockH = remarkLines.length * lineHeight;
  const firstLineY = 1139 - totalBlockH / 2 + lineHeight / 2;
  remarkLines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, firstLineY + idx * lineHeight);
  });

  // 8. Branded Footer Strip
  const footerHeight = 96;
  const footerY = height - footerHeight;
  ctx.fillStyle = '#0B3D2E';
  ctx.fillRect(0, footerY, width, footerHeight);
  ctx.fillStyle = '#C99A3B';
  ctx.fillRect(0, footerY, width, 4);

  ctx.fillStyle = '#E8D7A8';
  ctx.font = `600 25px ${sansFont}`;
  ctx.fillText('ফ্রি উদ্যোগ: Dinora Tech (Dinora) · tech.deenora.app', width / 2, footerY + 50);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('ছবি তৈরি করা যায়নি।'));
      },
      'image/png',
      1,
    );
  });
}
