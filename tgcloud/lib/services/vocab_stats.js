
import { loadSettings } from "../config.js";
import { and, eq, gte, selectAll, sql } from "../db.js";
import { countVocab, listVocab } from "../repo/vocab.js";
import { getUserById } from "../users.js";
import { DAY, addDays, todayIn } from "../time.js";
import { asDate, asIso, roundHalfEven, utcNowIso } from "../_shared.js";

export const ACTIVITY_DAYS = 14;
export const ACCURACY_WINDOW_DAYS = 30;

export const MASTERED_INTERVAL_DAYS = 7;
export const SUCCESS_GRADE = 2;

export function stageOf(card) {
  if (Number(card?.repetitions ?? 0) === 0) return "new";
  if (Number(card?.interval_days ?? 0) >= MASTERED_INTERVAL_DAYS) return "mastered";
  return "learning";
}

export async function vocabStats(userId, now = null) {
  const current = asIso(now) ?? utcNowIso();
  const settings = await loadSettings();
  const user = await getUserById(userId);
  const tzName = resolveTimezone(user?.timezone, settings.timezone);

  const total = await countVocab(userId);
  const cards = total > 0 ? await listVocab(userId, total, 0, null) : [];

  const stages = { new: 0, learning: 0, mastered: 0 };
  let due = 0;
  const currentMs = asDate(current).getTime();
  for (const card of cards) {
    stages[stageOf(card)] += 1;
    const dueMs = asDate(card.due_at)?.getTime() ?? 0;
    if (dueMs <= currentMs) due += 1;
  }

  const since = asIso(new Date(asDate(current).getTime() - ACCURACY_WINDOW_DAYS * DAY));
  const reviewRows = await selectAll(sql`
    SELECT grade, reviewed_at FROM vocab_reviews
    WHERE ${and(eq("user_id", userId), gte("reviewed_at", since))}
  `);

  const success = reviewRows.filter((row) => Number(row.grade) >= SUCCESS_GRADE).length;
  const accuracy =
    reviewRows.length > 0 ? roundHalfEven(success / reviewRows.length, 3) : null;

  const buckets = new Map();
  const today = todayIn(tzName, asDate(current));
  for (let back = ACTIVITY_DAYS - 1; back >= 0; back -= 1) {
    const day = addDays(today, -back);
    buckets.set(day, { date: day, reviews: 0, success: 0 });
  }
  for (const row of reviewRows) {
    const key = todayIn(tzName, asDate(row.reviewed_at));
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.reviews += 1;
    if (Number(row.grade) >= SUCCESS_GRADE) bucket.success += 1;
  }
  const days = [...buckets.keys()].sort().map((key) => buckets.get(key));

  return {
    total,
    due,
    stages,
    reviews_30d: reviewRows.length,
    accuracy_30d: accuracy,
    activity: days,
  };
}

export function resolveTimezone(tzName, fallback = "Asia/Tehran") {
  const candidate = tzName || fallback || "Asia/Tehran";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return fallback || "Asia/Tehran";
  }
}
