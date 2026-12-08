// Missed quizzes close after the deadline during the scheduled tick because serverless has no cron

import { getAssignment } from "../repo/assignments.js";
import { getGroup } from "../repo/groups.js";
import { getReviewForSubmission, updateReviewStatus } from "../repo/reviews.js";
import { listQuizzesForSubmission } from "../repo/quizzes.js";
import { listPendingSubmissionsPastDue, updateSubmissionStatus } from "../repo/submissions.js";
import { getUserById } from "../users.js";
import { reportQuizScore } from "./submission_report.js";
import { IN_REVIEW } from "./submission_status.js";

export async function markMissedQuizzes(now = null) {
  const rows = await listPendingSubmissionsPastDue(now);
  let marked = 0;

  for (const submission of rows) {
    try {
      // An empty quiz after a start means the student never answered

      const quizzes = await listQuizzesForSubmission(submission.id);
      if (quizzes.length > 0) continue;

      const review = await getReviewForSubmission(submission.id);
      if (!review) continue;
      // Missing AI output does not count against the student
      if (review.status === "failed") continue;

      const assignment = await getAssignment(submission.assignment_id);
      if (!assignment) continue;
      const group = await getGroup(assignment.group_id);
      if (!group) continue;
      const submitter = await getUserById(submission.user_id);

      await updateReviewStatus(review.id, "quiz_skipped");
      await updateSubmissionStatus(submission.id, IN_REVIEW);
      await reportQuizScore(
        assignment,
        group,
        submitter,
        submission,
        { skipped: true },
        review.ai_summary ?? null,
      );
      marked += 1;
    } catch (error) {
      console.error("could not mark the missed quiz", submission?.id, error);
    }
  }

  return marked;
}
