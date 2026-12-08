
import { and, eq, gte, inArray, lt, selectAll, sql } from "../db.js";
import { addDays, localToUtcIso, todayIn } from "../time.js";
import { asDate, asIso, roundHalfEven, utcNowIso } from "../_shared.js";

const SUCCESS_GRADE = 2;

export const RANGES = [7, 30, 90];

export const DEFAULT_RANGE = 30;

export function normalizeRange(days) {
  const value = Number(days);
  if (!Number.isInteger(value)) return DEFAULT_RANGE;
  return RANGES.includes(value) ? value : DEFAULT_RANGE;
}

export function rate(numerator, denominator) {
  const top = Number(numerator ?? 0);
  const bottom = Number(denominator ?? 0);
  if (bottom <= 0) return null;
  return roundHalfEven(top / bottom, 3);
}

export async function buildStudentActivity({
  groups = [],
  groupId = null,
  days = DEFAULT_RANGE,
  now = null,
  timezone = "Asia/Tehran",
} = {}) {
  const current = asIso(now) ?? utcNowIso();
  const range = normalizeRange(days);
  const today = todayIn(timezone, asDate(current));
  const from = addDays(today, -(range - 1));
  const start = localToUtcIso(from, "00:00", timezone);
  const end = localToUtcIso(addDays(today, 1), "00:00", timezone);

  const selected = groupId ? groups.filter((group) => group.id === groupId) : groups;
  const groupIds = selected.map((group) => group.id);
  if (groupIds.length === 0) return [];

  const members = await selectAll(sql`
    SELECT m.group_id AS group_id, m.user_id AS user_id,
           u.first_name AS first_name, u.username AS username
    FROM group_members m
    JOIN users u ON u.id = m.user_id
    WHERE ${and(inArray("m.group_id", groupIds), eq("m.role", "member"))}
    ORDER BY m.group_id, u.id
  `);
  if (members.length === 0) return [];

  const [submissions, quizzes, reviews, cards] = await Promise.all([
    studentSubmissions(groupIds, start, end),
    studentQuizzes(groupIds, start, end),
    studentVocabReviews(groupIds, start, end),
    studentVocabCards(groupIds),
  ]);

  const rows = members.map((member) => {
    const sent = submissions.get(member.user_id) ?? {};
    const exam = quizzes.get(member.user_id) ?? {};
    const words = reviews.get(member.user_id) ?? {};
    const known = cards.get(member.user_id) ?? {};
    const lastActivity = [sent.last_activity, words.last_activity]
      .filter(Boolean)
      .sort()
      .at(-1) ?? null;

    return {
      group_id: member.group_id,
      user_id: member.user_id,
      name: member.first_name ?? null,
      username: member.username ?? null,
      submissions: Number(sent.submissions ?? 0),
      approved: Number(sent.approved ?? 0),
      returned: Number(sent.returned ?? 0),
      pending: Number(sent.pending ?? 0),
      quizzes: Number(exam.quizzes ?? 0),
      quiz_questions: Number(exam.questions ?? 0),
      quiz_correct: Number(exam.correct ?? 0),
      quiz_accuracy: rate(exam.correct, exam.questions),
      avg_score: exam.avg_score ?? null,
      vocab_cards: Number(known.cards ?? 0),
      vocab_learned: Number(known.learned ?? 0),
      vocab_reviews: Number(words.reviews ?? 0),
      vocab_success: Number(words.success ?? 0),
      vocab_accuracy: rate(words.success, words.reviews),
      last_activity: lastActivity,
    };
  });

  rows.sort((left, right) => {
    if (right.submissions !== left.submissions) return right.submissions - left.submissions;
    if (right.vocab_reviews !== left.vocab_reviews) return right.vocab_reviews - left.vocab_reviews;
    const last = String(right.last_activity ?? "").localeCompare(String(left.last_activity ?? ""));
    if (last !== 0) return last;
    return studentName(left).localeCompare(studentName(right));
  });

  return rows;
}

export function studentName(row) {
  if (row?.name) return row.name;
  if (row?.username) return `@${row.username}`;
  return "";
}

async function studentSubmissions(groupIds, start, end) {
  const rows = await selectAll(sql`
    SELECT s.user_id AS user_id,
      COUNT(*) AS submissions,
      COUNT(CASE WHEN s.status = ${"approved"} THEN 1 END) AS approved,
      COUNT(CASE WHEN s.status IN (${"revision"}, ${"failed"}) THEN 1 END) AS returned,
      COUNT(CASE WHEN s.status = ${"in_review"} THEN 1 END) AS pending,
      MAX(s.submitted_at) AS last_activity
    FROM submissions s
    JOIN assignments a ON a.id = s.assignment_id
    WHERE ${and(inArray("a.group_id", groupIds), gte("s.submitted_at", start), lt("s.submitted_at", end))}
    GROUP BY s.user_id
  `);

  const map = new Map();
  for (const row of rows) map.set(Number(row.user_id), row);
  return map;
}

async function studentQuizzes(groupIds, start, end) {
  const rows = await selectAll(sql`
    SELECT s.user_id AS user_id, s.id AS submission_id,
      COUNT(*) AS questions,
      COUNT(CASE WHEN q.is_correct = 1 THEN 1 END) AS correct
    FROM quizzes q
    JOIN submissions s ON s.id = q.submission_id
    JOIN assignments a ON a.id = s.assignment_id
    WHERE ${and(
      inArray("a.group_id", groupIds),
      sql`q.user_answer IS NOT NULL`,
      gte("s.submitted_at", start),
      lt("s.submitted_at", end),
    )}
    GROUP BY s.user_id, s.id
  `);

  const map = new Map();
  for (const row of rows) {
    const userId = Number(row.user_id);
    const questions = Number(row.questions ?? 0);
    const correct = Number(row.correct ?? 0);
    const entry = map.get(userId) ?? { quizzes: 0, questions: 0, correct: 0, total: 0 };
    entry.quizzes += 1;
    entry.questions += questions;
    entry.correct += correct;
    entry.total += questions > 0 ? correct / questions : 0;
    map.set(userId, entry);
  }

  for (const entry of map.values()) {
    entry.avg_score = entry.quizzes > 0 ? roundHalfEven(entry.total / entry.quizzes, 3) : null;
  }
  return map;
}

async function studentVocabReviews(groupIds, start, end) {
  const rows = await selectAll(sql`
    SELECT vr.user_id AS user_id,
      COUNT(DISTINCT vr.id) AS reviews,
      COUNT(DISTINCT CASE WHEN vr.grade >= ${SUCCESS_GRADE} THEN vr.id END) AS success,
      MAX(vr.reviewed_at) AS last_activity
    FROM vocab_reviews vr
    JOIN group_members m ON m.user_id = vr.user_id
    WHERE ${and(
      inArray("m.group_id", groupIds),
      gte("vr.reviewed_at", start),
      lt("vr.reviewed_at", end),
    )}
    GROUP BY vr.user_id
  `);

  const map = new Map();
  for (const row of rows) map.set(Number(row.user_id), row);
  return map;
}

async function studentVocabCards(groupIds) {
  const rows = await selectAll(sql`
    SELECT c.user_id AS user_id,
      COUNT(DISTINCT c.id) AS cards,
      COUNT(DISTINCT CASE WHEN c.repetitions >= 1 THEN c.id END) AS learned
    FROM vocab_cards c
    JOIN group_members m ON m.user_id = c.user_id
    WHERE ${inArray("m.group_id", groupIds)}
    GROUP BY c.user_id
  `);

  const map = new Map();
  for (const row of rows) map.set(Number(row.user_id), row);
  return map;
}
