import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import type { SabakRecord } from '../types/hifz';
import {
  formatBnDate,
  formatBnShortWeekday,
  getLastNDaysKeys,
  getLocalDateKey,
  toBnDigits,
} from '../utils/bangla';

export interface WeeklyProgressPoint {
  date: string;
  dayShort: string;
  dateLabel: string;
  accuracy: number | null;
  sessions: number;
  mistakes: number;
  bestScore: number | null;
}

export interface WeeklyProgressSummary {
  series: WeeklyProgressPoint[];
  averageAccuracy: number | null;
  improvementDelta: number | null;
  totalSessions: number;
  activeDays: number;
}

export function buildWeeklyProgressData(
  records: SabakRecord[],
  studentId?: string,
): WeeklyProgressSummary {
  const days = getLastNDaysKeys(7);
  const todayKey = getLocalDateKey();

  const byDate = new Map<string, SabakRecord[]>();
  if (studentId) {
    for (const rec of records) {
      if (rec.studentId !== studentId) continue;
      const list = byDate.get(rec.date);
      if (list) list.push(rec);
      else byDate.set(rec.date, [rec]);
    }
  }

  const series: WeeklyProgressPoint[] = days.map((dateKey) => {
    const dayRecords = byDate.get(dateKey) ?? [];
    const weekday = formatBnShortWeekday(dateKey);
    const dayShort = dateKey === todayKey ? 'আজ' : weekday;
    const dateLabel = formatBnDate(dateKey);

    if (dayRecords.length === 0) {
      return {
        date: dateKey,
        dayShort,
        dateLabel,
        accuracy: null,
        sessions: 0,
        mistakes: 0,
        bestScore: null,
      };
    }

    const totalScore = dayRecords.reduce((sum, r) => sum + r.score, 0);
    const totalMistakes = dayRecords.reduce((sum, r) => sum + r.mistakesCount, 0);
    const bestScore = Math.max(...dayRecords.map((r) => r.score));
    const avg = Math.max(0, Math.min(100, Math.round(totalScore / dayRecords.length)));

    return {
      date: dateKey,
      dayShort,
      dateLabel,
      accuracy: avg,
      sessions: dayRecords.length,
      mistakes: totalMistakes,
      bestScore,
    };
  });

  const allWeekScores: number[] = [];
  const activeDayAccuracies: number[] = [];
  let totalSessions = 0;

  for (const pt of series) {
    if (pt.accuracy !== null) {
      activeDayAccuracies.push(pt.accuracy);
      totalSessions += pt.sessions;
      const dayRecs = byDate.get(pt.date) ?? [];
      for (const r of dayRecs) allWeekScores.push(r.score);
    }
  }

  const averageAccuracy =
    allWeekScores.length > 0
      ? Math.round(allWeekScores.reduce((s, v) => s + v, 0) / allWeekScores.length)
      : null;

  let improvementDelta: number | null = null;
  if (activeDayAccuracies.length >= 2) {
    improvementDelta =
      activeDayAccuracies[activeDayAccuracies.length - 1] - activeDayAccuracies[0];
  } else if (totalSessions >= 2 && studentId) {
    // Same-day multiple submissions: compare chronological latest vs earliest this week
    const weekSet = new Set(days);
    const weekChrono = records
      .filter((r) => r.studentId === studentId && weekSet.has(r.date))
      .slice()
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    if (weekChrono.length >= 2) {
      improvementDelta = weekChrono[weekChrono.length - 1].score - weekChrono[0].score;
    }
  }

  return {
    series,
    averageAccuracy,
    improvementDelta,
    totalSessions,
    activeDays: activeDayAccuracies.length,
  };
}

interface ChartTooltipPayloadItem {
  payload?: WeeklyProgressPoint;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
}

function WeeklyAccuracyTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const weekday = formatBnShortWeekday(pt.date);

  return (
    <div className="rounded-xl bg-white border border-[#BFD0C7] shadow-md px-3 py-2 text-xs text-[#11261E]">
      <p className="font-bold text-[#0B3D2E]">
        {pt.dateLabel}
        {weekday && pt.dateLabel !== weekday ? ` (${weekday})` : ''}
      </p>
      {pt.accuracy !== null ? (
        <div className="mt-1 space-y-0.5 tabular-nums">
          <p className="font-semibold text-[#15803D]">
            তিলাওয়াত নির্ভুলতা: {toBnDigits(pt.accuracy)}%
          </p>
          <p className="text-[#4C665B]">
            জমা: {toBnDigits(pt.sessions)}টি সবক · ভুল: {toBnDigits(pt.mistakes)}টি
          </p>
        </div>
      ) : (
        <p className="mt-1 text-[#556E63]">এই দিনে কোনো সবক জমা হয়নি</p>
      )}
    </div>
  );
}

interface WeeklyProgressChartProps {
  records: SabakRecord[];
  studentId?: string;
  studentName?: string;
}

export function WeeklyProgressChart({
  records,
  studentId,
  studentName,
}: WeeklyProgressChartProps) {
  const summary = useMemo(
    () => buildWeeklyProgressData(records, studentId),
    [records, studentId],
  );

  const delta = summary.improvementDelta;
  const isPositive = delta !== null && delta > 0;
  const isNegative = delta !== null && delta < 0;

  return (
    <section
      aria-label="সাপ্তাহিক অগ্রগতি চার্ট"
      className="bg-white rounded-2xl border border-[#DDE7E2] p-3.5 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#0B3D2E] shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-[#0B3D2E]">
              সাপ্তাহিক অগ্রগতি
            </h3>
            <span aria-hidden="true" className="text-[#CAD9D1]">
              ·
            </span>
            <span className="text-xs font-medium text-[#556E63]">গত ৭ দিন</span>
          </div>
          <p className="text-xs text-[#4C665B] mt-0.5">
            {studentName
              ? `${studentName}-এর গত ৭ দিনের তিলাওয়াত নির্ভুলতার ধারাবাহিকতা`
              : 'গত ৭ দিনের তিলাওয়াত নির্ভুলতা (%) ও উন্নতির চিত্র'}
          </p>
        </div>

        {/* Summary Stats */}
        {summary.totalSessions > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {summary.averageAccuracy !== null && (
              <div className="px-2.5 py-1 rounded-lg bg-[#F4F8F5] border border-[#DDE7E2] text-xs tabular-nums">
                <span className="text-[#4C665B]">গড় নির্ভুলতা: </span>
                <span className="font-bold text-[#0B3D2E]">
                  {toBnDigits(summary.averageAccuracy)}%
                </span>
              </div>
            )}

            {delta !== null && (
              <div
                className={`px-2.5 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 tabular-nums ${
                  isPositive
                    ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                    : isNegative
                      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                      : 'bg-[#F4F8F5] border-[#DDE7E2] text-[#476357]'
                }`}
              >
                {isPositive ? (
                  <>
                    <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                    <span>+{toBnDigits(delta)}% উন্নতি</span>
                  </>
                ) : isNegative ? (
                  <>
                    <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                    <span>{toBnDigits(delta)}% পরিবর্তন</span>
                  </>
                ) : (
                  <>
                    <Minus className="w-3.5 h-3.5 shrink-0" />
                    <span>স্থিতিশীল</span>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {summary.totalSessions > 0 ? (
        <>
          <div className="w-full h-[200px] sm:h-[220px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart
                data={summary.series}
                margin={{ top: 10, right: 8, left: -10, bottom: 2 }}
              >
                <defs>
                  <linearGradient id="weeklyAccuracyFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0B3D2E" stopOpacity={0.26} />
                    <stop offset="95%" stopColor="#0B3D2E" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#E6EFEA"
                />
                <XAxis
                  dataKey="dayShort"
                  tick={{ fill: '#4C665B', fontSize: 11, fontWeight: 500 }}
                  axisLine={{ stroke: '#DDE7E2' }}
                  tickLine={false}
                  dy={4}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  width={40}
                  tickFormatter={(v: number) => `${toBnDigits(v)}%`}
                  tick={{ fill: '#556E63', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={<WeeklyAccuracyTooltip />}
                  cursor={{ stroke: '#C99A3B', strokeWidth: 1, strokeDasharray: '4 4' }}
                />
                <ReferenceLine
                  y={85}
                  stroke="#C99A3B"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: 'লক্ষ্য ৮৫%',
                    position: 'insideTopRight',
                    fill: '#8E6A1C',
                    fontSize: 10,
                    fontWeight: 600,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="accuracy"
                  name="নির্ভুলতা"
                  stroke="#0B3D2E"
                  strokeWidth={2.5}
                  fill="url(#weeklyAccuracyFill)"
                  connectNulls
                  dot={{
                    r: 4,
                    fill: '#FFFFFF',
                    stroke: '#0B3D2E',
                    strokeWidth: 2.5,
                  }}
                  activeDot={{
                    r: 6,
                    fill: '#C99A3B',
                    stroke: '#FFFFFF',
                    strokeWidth: 2,
                  }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-2 pt-2.5 border-t border-[#EEF3F0] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#556E63] tabular-nums">
            <span>
              সক্রিয় দিন: {toBnDigits(summary.activeDays)}/৭ দিন · মোট সবক:{' '}
              {toBnDigits(summary.totalSessions)}টি
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-[#C99A3B] inline-block" aria-hidden="true" />
              <span>হলুদ রেখা: ৮৫% দক্ষতার লক্ষ্য</span>
            </span>
          </div>
        </>
      ) : (
        <div className="py-8 px-4 rounded-xl bg-[#F7FAF8] border border-dashed border-[#CAD9D1] text-center space-y-1.5">
          <p className="text-sm font-semibold text-[#0B3D2E]">
            গত ৭ দিনে এখনো কোনো সবক জমা হয়নি
          </p>
          <p className="text-xs text-[#556E63] max-w-md mx-auto leading-relaxed">
            তিলাওয়াত যাচাই করে &ldquo;সবক জমা দাও&rdquo; বাটনে চাপলেই আপনার দৈনিক নির্ভুলতার
            উন্নতি এখানে গ্রাফ আকারে দেখা যাবে।
          </p>
        </div>
      )}
    </section>
  );
}
