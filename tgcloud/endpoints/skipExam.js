
import { currentUser, fieldInt, ownSubmission } from "../lib/api.js";
import { examState } from "../lib/presenters.js";
import { getAssignment } from "../lib/repo/assignments.js";
import { getGroup } from "../lib/repo/groups.js";
import { listQuizzesForSubmission } from "../lib/repo/quizzes.js";
import { getReviewForSubmission, updateReviewStatus } from "../lib/repo/reviews.js";
import { getSubmission, updateSubmissionStatus } from "../lib/repo/submissions.js";
import { reportQuizScore } from "../lib/services/submission_report.js";
import { APPROVED, IN_REVIEW, REVISION } from "../lib/services/submission_status.js";
import { getUserById } from "../lib/users.js";

export default async function skipExam(input, ctx) {
  const user = await currentUser(ctx);
  const submissionId = fieldInt(input, "submission_id");

  const submission = await ownSubmission(user.id, submissionId);
  if (submission.status === APPROVED || submission.status === REVISION) {
    return examState(submission, await listQuizzesForSubmission(submission.id));
  }

  await updateSubmissionStatus(submission.id, IN_REVIEW);
  const current = (await getSubmission(submission.id)) ?? submission;

  const review = await getReviewForSubmission(submission.id);
  if (review) {
    await updateReviewStatus(review.id, "quiz_skipped");
  }

  await reportResult(current, review);

  return examState(current, await listQuizzesForSubmission(submission.id));
}

async function reportResult(submission, review) {
  try {
    const assignment = await getAssignment(submission.assignment_id);
    if (!assignment) return;
    const group = await getGroup(assignment.group_id);
    if (!group) return;
    const submitter = await getUserById(submission.user_id);
    await reportQuizScore(
      assignment,
      group,
      submitter,
      submission,
      { skipped: true },
      review?.ai_summary ?? null,
    );
  } catch (error) {
    console.error("could not report the skipped exam", submission?.id, error);
  }
}
