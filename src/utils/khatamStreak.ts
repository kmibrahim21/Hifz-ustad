import { getOffsetDateKey } from './bangla';

export type StreakMilestone = 7 | 30;

const CELEBRATED_STORAGE_KEY = 'hifz_ustad_khatam_milestones_v1';

export function calculateKhatamStreak(dailyLog: Record<string, number>): number {
  let streak = 0;
  let offset = (dailyLog[getOffsetDateKey(0)] ?? 0) > 0 ? 0 : 1;
  while ((dailyLog[getOffsetDateKey(offset)] ?? 0) > 0) {
    streak++;
    offset++;
  }
  return streak;
}

export function getKhatamStreakAnchorKey(
  dailyLog: Record<string, number>,
  streakDays: number,
): string {
  if (streakDays <= 0) return '';
  const startsToday = (dailyLog[getOffsetDateKey(0)] ?? 0) > 0;
  const startOffset = (startsToday ? 0 : 1) + (streakDays - 1);
  return getOffsetDateKey(startOffset);
}

export function getActiveStreakMilestone(streakDays: number): StreakMilestone | null {
  if (streakDays >= 30) return 30;
  if (streakDays >= 7) return 7;
  return null;
}

function readCelebratedSet(): Set<string> {
  try {
    const raw = localStorage.getItem(CELEBRATED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string'));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function writeCelebratedSet(entries: Set<string>): void {
  try {
    // Keep only the most recent 24 milestone records to stay tiny
    const list = Array.from(entries).slice(-24);
    localStorage.setItem(CELEBRATED_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

/**
 * Checks whether the current streak has hit a 7-day or 30-day milestone
 * that hasn't been celebrated yet for this streak cycle.
 * Returns the milestone (7 or 30) and marks it celebrated, or null.
 */
export function claimStreakMilestoneCelebration(
  dailyLog: Record<string, number>,
): StreakMilestone | null {
  const streakDays = calculateKhatamStreak(dailyLog);
  const milestone: StreakMilestone | null =
    streakDays === 30 ? 30 : streakDays === 7 ? 7 : null;

  if (!milestone) return null;

  const anchor = getKhatamStreakAnchorKey(dailyLog, streakDays);
  if (!anchor) return null;

  const claimKey = `${anchor}:${milestone}`;
  const celebrated = readCelebratedSet();
  if (celebrated.has(claimKey)) {
    return null;
  }

  celebrated.add(claimKey);
  writeCelebratedSet(celebrated);
  return milestone;
}
