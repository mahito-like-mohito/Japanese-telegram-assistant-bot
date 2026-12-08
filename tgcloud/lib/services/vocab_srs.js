
import { DAY } from "../time.js";
import { asDate, asIso, roundHalfEven } from "../_shared.js";

export const GRADE_AGAIN = 0;
export const GRADE_HARD = 1;
export const GRADE_GOOD = 2;
export const GRADE_EASY = 3;

export const MIN_EASE = 1.3;

const GRADE_TO_Q = { [GRADE_AGAIN]: 0, [GRADE_HARD]: 2, [GRADE_GOOD]: 4, [GRADE_EASY]: 5 };

export function normalizeWord(word) {
  return String(word ?? "").trim().toLowerCase();
}

export function nextInterval(ease, interval, repetitions, grade) {
  const quality = GRADE_TO_Q[grade] ?? 3;

  if (quality < 3) {
    const newReps = 0;
    const newInterval = grade === GRADE_AGAIN ? 0 : Math.max(1, Math.floor(interval / 2));
    const newEase = Math.max(MIN_EASE, ease - 0.2);
    return [newEase, newInterval, newReps];
  }

  let newEase = ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  newEase = Math.max(MIN_EASE, newEase);

  const newReps = repetitions + 1;
  let newInterval;
  if (newReps === 1) newInterval = 1;
  else if (newReps === 2) newInterval = 6;
  else newInterval = Math.max(1, roundHalfEven(interval * newEase));

  if (grade === GRADE_HARD) newInterval = Math.max(1, roundHalfEven(newInterval * 0.85));

  if (grade === GRADE_EASY) {
    newInterval = Math.max(
      newInterval,
      interval ? roundHalfEven(interval * newEase * 1.15) : 3,
    );
  }

  return [newEase, newInterval, newReps];
}

export function nextDueAt(intervalDays, now = null) {
  const base = asDate(now) ?? new Date();
  if (intervalDays <= 0) return asIso(base);
  return asIso(new Date(base.getTime() + intervalDays * DAY));
}
