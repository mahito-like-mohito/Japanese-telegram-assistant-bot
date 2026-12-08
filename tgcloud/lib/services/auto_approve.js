
import { loadSettings } from "../config.js";
import { updateReviewStatus } from "../repo/reviews.js";
import { updateSubmissionStatus } from "../repo/submissions.js";
import { APPROVED } from "./submission_status.js";

const AUTO_APPROVED_FEEDBACK = "تأیید خودکار دستیار: عملکرد تکلیف عالی ارزیابی شد.";

export async function maybeAutoApprove(submission, quizzes, review) {
  const settings = await loadSettings();
  const threshold = Number(settings.auto_approve_threshold ?? settings.autoApproveThreshold ?? 0.8);
  if (threshold > 1.0) return false;
  if (!submission || submission.status === APPROVED) return false;
  if (!review || !review.ai_summary) return false;
  if (!quizzes || quizzes.length === 0) return false;
  if (quizzes.some((quiz) => quiz.user_answer === null || quiz.user_answer === undefined)) {
    return false;
  }

  const correct = quizzes.filter((quiz) => quiz.is_correct).length;
  const score = correct / quizzes.length;
  if (score < threshold) return false;

  await updateSubmissionStatus(submission.id, APPROVED);
  if (review.status !== "approved") {
    const feedback = review.feedback_fa || AUTO_APPROVED_FEEDBACK;
    await updateReviewStatus(review.id, "approved", feedback);
  }
  return true;
}
