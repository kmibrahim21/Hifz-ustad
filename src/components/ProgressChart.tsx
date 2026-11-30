import type { SabakRecord } from '../types/hifz';
import { formatBnShortWeekday, getLastNDaysKeys, toBnDigits } from '../utils/bangla';

interface ProgressChartProps {
  records: SabakRecord[];
}

export function ProgressChart({ records }: ProgressChartProps) {
  const days = getLastNDaysKeys(7);

  const points = days.map((dateKey) => {
    const dayRecords = records.filter((r) => r.date === dateKey);
    const avg =
      dayRecords.length > 0
        ? Math.round(dayRecords.reduce((sum, r) => sum + r.score, 0) / dayRecords.length)
        : null;
    return {
      dateKey,
      label: formatBnShortWeekday(dateKey),
      score: avg,
      count: dayRecords.length,
    };
  });

  const width = 360;
  const height = 160;
  const padTop = 26;
  const padBottom = 28;
  const chartHeight = height - padTop - padBottom;
  const colWidth = width / 7;
  const barWidth = 24;
  const passY = padTop + chartHeight * (1 - 70 / 100);

  return (
    <div className="w-full">
      <div className="flex items-center justify-between text-xs text-[#4C665B] mb-2">
        <span>গত ৭ দিনের নম্বর</span>
        <span className="tabular-nums">মানদণ্ড: ৭০+</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-40 overflow-visible"
        role="img"
        aria-label="গত ৭ দিনের অগ্রগতি চার্ট"
      >
        {/* 70-point dashed reference line */}
        <line
          x1={0}
          y1={passY}
          x2={width}
          y2={passY}
          stroke="#C99A3B"
          strokeDasharray="4 4"
          strokeWidth={1}
          opacity={0.7}
        />
        {/* Baseline */}
        <line
          x1={0}
          y1={padTop + chartHeight}
          x2={width}
          y2={padTop + chartHeight}
          stroke="#DDE7E2"
          strokeWidth={1}
        />

        {points.map((pt, idx) => {
          const cx = idx * colWidth + colWidth / 2;
          const x = cx - barWidth / 2;
          const scoreVal = pt.score ?? 0;
          const barH = pt.score !== null ? Math.max(8, (scoreVal / 100) * chartHeight) : 6;
          const y = padTop + chartHeight - barH;
          const fill =
            pt.score === null
              ? '#E6EEEA'
              : pt.score < 70
                ? '#DC2626'
                : pt.score >= 85
                  ? '#0B3D2E'
                  : '#C99A3B';

          return (
            <g key={pt.dateKey}>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={barH}
                rx={6}
                fill={fill}
              />
              {pt.score !== null && (
                <text
                  x={cx}
                  y={y - 6}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="600"
                  fill={pt.score < 70 ? '#B91C1C' : '#11261E'}
                >
                  {toBnDigits(pt.score)}
                </text>
              )}
              <text
                x={cx}
                y={height - 8}
                textAnchor="middle"
                fontSize="11"
                fill="#4C665B"
              >
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
