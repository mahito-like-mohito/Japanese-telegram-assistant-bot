
import { and, eq, execute, insertRow, selectAll, selectOne, sql, updateRow } from "../db.js";
import { isoUtc } from "../time.js";
import { field, inFragment, toBool } from "../_shared.js";

function normalizeQuiz(row) {
  if (!row) return null;
  return { ...row, is_correct: toBool(row.is_correct) };
}

function normalizeQuestion(item) {
  if (Array.isArray(item)) {
    return {
      question: item[0],
      options: item[1],
      correctIndex: item[2],
      explanationFa: item[3] ?? null,
    };
  }
  return {
    question: field(item, "question", "question"),
    options: field(item, "options", "options"),
    correctIndex: field(item, "correctIndex", "correct_index"),
    explanationFa: field(item, "explanationFa", "explanation_fa") ?? null,
  };
}

export async function createQuiz(
  submissionId,
  question,
  options,
  correctIndex,
  explanationFa = null,
  orderIndex = 0,
  exam = null,
) {
  const now = isoUtc();
  const id = await insertRow("quizzes", {
    submission_id: submissionId,
    question,
    options_json: JSON.stringify(options ?? []),
    correct_index: correctIndex,
    explanation_fa: explanationFa ?? null,
    order_index: orderIndex,
    level: exam?.level ?? null,
    requested_count: exam?.requestedCount ?? null,
    created_at: now,
    updated_at: now,
  });
  return normalizeQuiz(await getQuizById(id));
}

export async function createQuizzes(submissionId, questions, expectedVersion = null, exam = null) {
  const existing = await listQuizzesForSubmission(submissionId);
  if (existing.length > 0) return existing;

  const items = (questions ?? []).map((raw) => normalizeQuestion(raw));
  if (items.length === 0) return [];

  const now = isoUtc();
  const params = {
    ":submission_id": submissionId,
    ":level": exam?.level ?? null,
    ":requested_count": exam?.requestedCount ?? null,
    ":created_at": now,
    ":updated_at": now,
  };
  const selects = items.map((item, index) => {
    params[`:question_${index}`] = item.question;
    params[`:options_${index}`] = JSON.stringify(item.options ?? []);
    params[`:correct_${index}`] = item.correctIndex;
    params[`:explanation_${index}`] = item.explanationFa ?? null;
    params[`:order_${index}`] = index;
    const guard =
      expectedVersion === null || expectedVersion === undefined
        ? ""
        : ` FROM submissions s
             WHERE s.id = :submission_id
               AND s.content_version = :expected_version`;
    if (expectedVersion === null || expectedVersion === undefined) {
      return `SELECT :submission_id, :question_${index}, :options_${index},
                    :correct_${index}, :explanation_${index}, :order_${index},
                    :level, :requested_count, :created_at, :updated_at`;
    }
    return `SELECT :submission_id, :question_${index}, :options_${index},
                    :correct_${index}, :explanation_${index}, :order_${index},
                    :level, :requested_count, :created_at, :updated_at${guard}`;
  });
  if (expectedVersion !== null && expectedVersion !== undefined) {
    params[":expected_version"] = expectedVersion;
  }

  const columns = `submission_id, question, options_json, correct_index,
                    explanation_fa, order_index, level, requested_count,
                    created_at, updated_at`;
  try {
    // One atomic statement attaches the complete question set only to the current content version
    await execute(
      `INSERT INTO quizzes (${columns})
       ${selects.join(" UNION ALL ")}`,
      params,
    );
  } catch (error) {
    if (!String(error?.message ?? "").includes("UNIQUE constraint failed")) {
      throw error;
    }
    // A concurrent writer may have stored the same set first
  }

  const persisted = await listQuizzesForSubmission(submissionId);
  const contiguous = persisted.every(
    (quiz, index) => Number(quiz.order_index) === index,
  );
  if (persisted.length > 0 && (!contiguous || persisted.length !== items.length)) {
    throw new Error("the quiz set was not persisted atomically");
  }
  return persisted;
}

export async function getQuizForSubmission(submissionId) {
  const row = await selectOne(
    sql`SELECT * FROM quizzes WHERE ${eq("submission_id", submissionId)} ORDER BY order_index LIMIT 1`,
  );
  return normalizeQuiz(row);
}

export async function listQuizzesForSubmission(submissionId) {
  const rows = await selectAll(
    sql`SELECT * FROM quizzes WHERE ${eq("submission_id", submissionId)} ORDER BY order_index`,
  );
  return rows.map(normalizeQuiz);
}

export async function getQuizAt(submissionId, orderIndex) {
  const row = await selectOne(
    sql`SELECT * FROM quizzes WHERE ${and(eq("submission_id", submissionId), eq("order_index", orderIndex))} ORDER BY id LIMIT 1`,
  );
  return normalizeQuiz(row);
}

export async function recordQuizAnswer(quizId, userAnswer, isCorrect) {
  const quiz = await getQuizById(quizId);
  if (!quiz) return null;
  if (quiz.user_answer !== null && quiz.user_answer !== undefined) return null;
  await updateRow(
    "quizzes",
    {
      user_answer: userAnswer,
      is_correct: isCorrect ? 1 : 0,
      attempts: Number(quiz.attempts ?? 0) + 1,
      updated_at: isoUtc(),
    },
    "id = :id",
    { ":id": quizId },
  );
  return null;
}

export async function quizStateForUser(userId, assignmentIds) {
  if (!assignmentIds || assignmentIds.length === 0) return {};
  const rows = await selectAll(sql`
    SELECT s.assignment_id AS assignment_id,
           COUNT(q.id) AS total,
           SUM(CASE WHEN q.user_answer IS NULL THEN 1 ELSE 0 END) AS unanswered
    FROM submissions s
    JOIN quizzes q ON q.submission_id = s.id
    WHERE ${and(sql`s.user_id = ${userId}`, inFragment("s.assignment_id", assignmentIds))}
    GROUP BY s.assignment_id
  `);
  const state = {};
  for (const row of rows) {
    state[row.assignment_id] = {
      total: Number(row.total ?? 0),
      unanswered: Number(row.unanswered ?? 0),
    };
  }
  return state;
}

export async function quizAnswerStats(userId) {
  const rows = await selectAll(sql`
    SELECT q.is_correct AS is_correct
    FROM quizzes q
    JOIN submissions s ON s.id = q.submission_id
    WHERE ${and(sql`s.user_id = ${userId}`, sql`q.user_answer IS NOT NULL`)}
  `);
  let answered = 0;
  let correct = 0;
  for (const row of rows) {
    answered += 1;
    if (toBool(row.is_correct)) correct += 1;
  }
  return { answered, correct };
}

export function getOptions(quiz) {
  if (!quiz) return [];
  const raw = quiz.options_json;
  if (raw === null || raw === undefined) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? [...parsed] : [];
}

async function getQuizById(quizId) {
  const row = await selectOne(sql`SELECT * FROM quizzes WHERE ${eq("id", quizId)} LIMIT 1`);
  return normalizeQuiz(row);
}
