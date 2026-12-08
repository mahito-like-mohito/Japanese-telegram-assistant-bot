
import { badRequest, currentUser, fieldInt, fieldStr, ownSubmission, unavailable } from "../lib/api.js";
import { examState } from "../lib/presenters.js";
import { createQuizzes, listQuizzesForSubmission } from "../lib/repo/quizzes.js";
import { getReviewForSubmission, markReviewQuizReady } from "../lib/repo/reviews.js";
import {
  buildExam,
  EXAM_ERROR_FILE_MISSING,
  EXAM_ERROR_FILE_REJECTED,
  ExamBuildError,
  LEVELS,
  QUESTION_COUNTS,
} from "../lib/services/ai_feedback.js";
import { normalize } from "../lib/services/locale.js";
import { resolveSubmissionFile } from "../lib/services/submission_file.js";
import { buildAiProvider } from "../lib/services/webapp_intake.js";

export default async function startExam(input, ctx) {
  const user = await currentUser(ctx);
  const submissionId = fieldInt(input, "submission_id");

  const submission = await ownSubmission(user.id, submissionId);

  const existing = await listQuizzesForSubmission(submission.id);
  if (existing.length > 0) {
    return examState(submission, existing);
  }

  const count = fieldInt(input, "count");
  const level = fieldStr(input, "level");
  const requestedLocale = fieldStr(input, "locale", false);
  const locale = normalize(requestedLocale ?? user.locale);
  if (!QUESTION_COUNTS.includes(count)) {
    badRequest("invalid_count", `count must be one of ${QUESTION_COUNTS}`);
  }
  if (!LEVELS.includes(level)) {
    badRequest("invalid_level", `level must be one of ${LEVELS}`);
  }

  const review = await getReviewForSubmission(submission.id);
  // Questions use the student file instead of the AI summary

  // Staged Gemini files are reused before downloading the original Telegram file
  const provider = await buildAiProvider();
  const homework = await resolveSubmissionFile(submission, provider);
  let exam;
  try {
    exam = await buildExam(
      provider,
      review?.topic || "",
      review?.ai_summary || "",
      count,
      level,
      {
        locale,
        fileBytes: homework.bytes,
        mimeType: homework.mimeType,
        fileReference: homework.fileReference,
      },
    );
  } catch (error) {
    if (error instanceof ExamBuildError) {
      if (error.code === EXAM_ERROR_FILE_REJECTED) {
        badRequest("exam_file_rejected", "the model could not read the homework file");
      }
      if (error.code === EXAM_ERROR_FILE_MISSING) {
        badRequest("exam_file_missing", "the homework file could not be read");
      }
      unavailable("exam_build_failed", "could not build the exam, try again later");
    }
    throw error;
  }
  if (!exam || !exam.questions || exam.questions.length === 0) {
    unavailable("exam_build_failed", "could not build the exam, try again later");
  }

  const sourceVersion = Number(submission.content_version ?? 1);
  const quizzes = await createQuizzes(
    submission.id,
    exam.questions.map((question) => [
      question.question,
      question.options,
      question.correct_index,
      question.explanation_fa ?? null,
    ]),
    sourceVersion,
    { level, requestedCount: count },
  );
  if (quizzes.length !== exam.questions.length) {
    unavailable("exam_build_failed", "the homework changed while the exam was being built");
  }
  if (review) {
    await markReviewQuizReady(review.id, sourceVersion);
  }
  return examState(submission, quizzes);
}
