
import { loadSettings } from "../config.js";
import { EXAM_SCHEMA, SUMMARY_SCHEMA } from "../ai/gemini.js";
import { examPrompt, LEVELS as EXAM_LEVELS, SUMMARY_PROMPT_V1 } from "../ai/prompts.js";
import { ExamResult, QuizData, SummaryResult, stripPersianGloss } from "../ai/schemas.js";
import { sleepMs } from "../_shared.js";

export const QUESTION_COUNTS = [3, 5, 10];
export const MAX_QUESTIONS = Math.max(...QUESTION_COUNTS);
export const LEVELS = [...EXAM_LEVELS];

export async function summarizeSubmission(aiProvider, fileBytes = null, mimeType = null) {
  const outcome = await callModel(
    aiProvider,
    SummaryResult,
    SUMMARY_PROMPT_V1,
    SUMMARY_SCHEMA,
    fileBytes,
    mimeType,
  );
  return outcome.value;
}

// Staged Gemini files keep summary requests small and fast
export async function summarizeSubmissionFile(
  aiProvider,
  fileReference,
  mimeType = null,
  options = {},
) {
  const outcome = await callModel(
    aiProvider,
    SummaryResult,
    SUMMARY_PROMPT_V1,
    SUMMARY_SCHEMA,
    null,
    mimeType,
    null,
    null,
    { ...fileReference, mimeType: fileReference?.mimeType ?? mimeType },
    Number(options.maxAttempts ?? 1),
  );
  return outcome.value;
}

// Exam questions come from the student file while only instructions follow the interface locale
export async function buildExam(aiProvider, topic, summary, count, level, options = {}) {
  if (!LEVELS.includes(level)) {
    throw new ExamBuildError(EXAM_ERROR_INVALID_LEVEL, `unsupported exam level: ${level}`);
  }
  const wanted = Math.max(1, Math.min(count, MAX_QUESTIONS));
  const { fileBytes = null, mimeType = null, fileReference = null } = options ?? {};
  const locale = options?.locale === "en" ? "en" : "fa";
  const hasFileReference = Boolean(fileReference?.uri && fileReference?.name);
  if ((!fileBytes || !fileBytes.length || !mimeType) && !hasFileReference) {
    throw new ExamBuildError(EXAM_ERROR_FILE_MISSING, "the homework file is missing");
  }
  const outcome = await callModel(
    aiProvider,
    ExamResult,
    examPrompt(topic, summary, wanted, level, { locale }),
    EXAM_SCHEMA,
    fileBytes,
    mimeType,
    wanted,
    locale,
    hasFileReference
      ? { ...fileReference, mimeType: fileReference?.mimeType ?? mimeType }
      : null,
    Number(options.maxAttempts ?? 1),
  );
  if (!outcome.value) {
    // Nearly valid exams are repaired locally because another model call could exceed the invocation limit
    const repaired = repairExamQuestions(outcome.raw, wanted, locale);
    if (repaired) {
      console.warn("the exam was repaired from the model answer", {
        questions: repaired.questions.length,
        wanted,
        dropped: repaired.dropped ?? [],
      });
      const randomSource = typeof options?.random === "function" ? options.random : Math.random;
      return randomizeExamAnswers(repaired, randomSource);
    }
    throw new ExamBuildError(outcome.errorCode, outcome.errorMessage);
  }
  const randomSource = typeof options?.random === "function" ? options.random : Math.random;
  return randomizeExamAnswers(outcome.value, randomSource);
}

// Repair preserves answer positions and drops only questions that cannot be fixed
export function repairExamQuestions(raw, wantedCount, locale) {
  const questions = raw?.questions;
  if (!Array.isArray(questions)) return null;
  const wanted = Math.max(1, Number(wantedCount) || 1);
  // Incomplete exams are rejected because missing questions cannot be repaired
  if (questions.length < wanted) return null;
  const repaired = [];
  const stems = new Set();
  const dropped = [];
  for (const item of questions) {
    if (repaired.length >= wanted) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      dropped.push("the question is not an object");
      continue;
    }
    if (!Array.isArray(item.options)) {
      dropped.push("the options are not a list");
      continue;
    }
    const options = item.options.map((option) => stripPersianGloss(option));
    let parsed = null;
    try {
      // Missing explanations do not invalidate otherwise usable questions
      parsed = QuizData.parse({ ...item, options }, locale, {
        allowMissingExplanation: true,
      });
    } catch (error) {
      dropped.push(String(error?.message ?? error).slice(0, 120));
      continue;
    }
    const stem = parsed.question.trim();
    if (stems.has(stem)) {
      dropped.push("the question is repeated");
      continue;
    }
    stems.add(stem);
    repaired.push(parsed);
  }
  if (repaired.length === 0) return null;
  const exam = new ExamResult(repaired);
  // Repair reasons stay in platform logs for diagnosis
  exam.dropped = dropped;
  return exam;
}

// Correct answers are balanced across all positions instead of following a fixed order
export function randomizeExamAnswers(exam, randomSource = Math.random) {
  if (!exam?.questions?.length) return exam;
  const positions = balancedCorrectPositions(exam.questions.length, randomSource);
  const questions = exam.questions.map((question, index) => {
    const options = [...question.options];
    const correctIndex = Number(question.correct_index);
    const targetIndex = positions[index];
    if (
      !Number.isInteger(correctIndex) ||
      correctIndex < 0 ||
      correctIndex >= options.length ||
      !Number.isInteger(targetIndex) ||
      targetIndex < 0 ||
      targetIndex >= options.length
    ) {
      return question;
    }
    const correctOption = options[correctIndex];
    options[correctIndex] = options[targetIndex];
    options[targetIndex] = correctOption;
    return { ...question, options, correct_index: targetIndex };
  });
  return new ExamResult(questions);
}

function balancedCorrectPositions(count, randomSource) {
  const fullCycles = Math.floor(count / 4);
  const positions = [];
  for (let position = 0; position < 4; position += 1) {
    for (let copy = 0; copy < fullCycles; copy += 1) {
      positions.push(position);
    }
  }
  const pool = shuffle([0, 1, 2, 3], randomSource);
  positions.push(...pool.slice(0, count % 4));
  const result = shuffle(positions, randomSource);

  // Larger exams use both halves of the answer positions
  if (count >= 2 && result.every((position) => position < 2)) {
    const index = randomInt(randomSource, count);
    result[index] = 2 + randomInt(randomSource, 2);
  } else if (count >= 2 && result.every((position) => position >= 2)) {
    const index = randomInt(randomSource, count);
    result[index] = randomInt(randomSource, 2);
  }
  return result;
}

function shuffle(items, randomSource) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = randomInt(randomSource, index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function randomInt(randomSource, maximum) {
  const raw = Number(randomSource());
  const normalized = Number.isFinite(raw)
    ? Math.min(Math.max(raw, 0), 0.999999999)
    : 0;
  return Math.floor(normalized * maximum);
}

export const EXAM_ERROR_FILE_REJECTED = "file_rejected";
export const EXAM_ERROR_FILE_MISSING = "file_missing";
export const EXAM_ERROR_INVALID_LEVEL = "invalid_level";
export const EXAM_ERROR_MODEL_FAILED = "model_failed";

export class ExamBuildError extends Error {
  constructor(code, message = null) {
    super(message ?? code);
    this.name = "ExamBuildError";
    this.code = code ?? EXAM_ERROR_MODEL_FAILED;
  }
}

async function callModel(
  aiProvider,
  model,
  prompt,
  schema,
  fileBytes = null,
  mimeType = null,
  expectedCount = null,
  expectedLocale = null,
  fileReference = null,
  maxAttempts = null,
) {
  const settings = await loadSettings();
  const maxRetries = Math.max(
    1,
    Number(maxAttempts ?? settings.ai_max_retries ?? 3),
  );
  let lastError = null;
  let lastRaw = null;
  let errorCode = EXAM_ERROR_MODEL_FAILED;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const raw = fileReference?.uri
        ? await aiProvider.generateStructuredFromFile(prompt, schema, fileReference)
        : await aiProvider.generateStructured(prompt, schema, fileBytes, mimeType);
      // Raw model answers remain available for local repair
      lastRaw = raw;
      return {
        value: model.parse(raw, expectedCount, expectedLocale),
        errorCode: null,
        errorMessage: null,
        raw,
      };
    } catch (error) {
      lastError = error;
      const hadFile = Boolean(fileReference?.uri || (fileBytes && fileBytes.length));
      errorCode = errorCodeOf(error, hadFile);

      console.error("ai call failed", describeError(error), { attempt, maxRetries, errorCode });
      if (!isRetryable(error) || attempt >= maxRetries) break;
      // Validation errors are not retried because they consume quota without fixing the response
      if (error?.name !== "ValidationError") {
        await sleepMs(2 * attempt * 1000);
      }
    }
  }

  return {
    value: null,
    errorCode,
    errorMessage: String(lastError?.message ?? "").slice(0, 300),
    raw: lastRaw,
  };
}

function describeError(error) {
  return {
    name: error?.name ?? null,
    status: Number(error?.status ?? 0) || null,
    message: String(error?.message ?? error).slice(0, 300),
  };
}

// Network and rate limit failures can be retried while rejected files and credentials cannot
function isRetryable(error) {
  if (!error) return false;
  if (error?.name === "ValidationError") return false;
  const status = Number(error?.status ?? 0);
  if (status >= 400 && status < 500 && status !== 429) return false;
  return true;
}

function errorCodeOf(error, hadFile) {
  if (!error) return EXAM_ERROR_MODEL_FAILED;
  if (error?.name === "ValidationError") return EXAM_ERROR_MODEL_FAILED;
  const status = Number(error?.status ?? 0);
  if (hadFile && (status === 400 || status === 413 || status === 415)) {
    return EXAM_ERROR_FILE_REJECTED;
  }
  return EXAM_ERROR_MODEL_FAILED;
}
