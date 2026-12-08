
import { currentUser, fieldInt, ownSubmission } from "../lib/api.js";
import { examState } from "../lib/presenters.js";
import { listQuizzesForSubmission } from "../lib/repo/quizzes.js";
import { getReviewForSubmission } from "../lib/repo/reviews.js";

export default async function exam(input, ctx) {
  const user = await currentUser(ctx);
  const submissionId = fieldInt(input, "submission_id");
  const submission = await ownSubmission(user.id, submissionId);

  const quizzes = await listQuizzesForSubmission(submission.id);
  const review = await getReviewForSubmission(submission.id);

  const payload = examState(submission, quizzes);
  payload.review = review
    ? {
        status: review.status,
        ai_summary: review.ai_summary ?? null,
        topic: review.topic ?? null,
        feedback_fa: review.feedback_fa ?? null,
      }
    : null;
  return payload;
}
