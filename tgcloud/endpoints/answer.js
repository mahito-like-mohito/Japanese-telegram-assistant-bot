
import { badRequest, currentUser, fieldInt, notFound, ownSubmission } from "../lib/api.js";
import { examState } from "../lib/presenters.js";
import { getAssignment } from "../lib/repo/assignments.js";
import { getGroup } from "../lib/repo/groups.js";
import { getOptions, getQuizAt, listQuizzesForSubmission, recordQuizAnswer } from "../lib/repo/quizzes.js";
import { getReviewForSubmission } from "../lib/repo/reviews.js";
import { getSubmission, updateSubmissionStatus } from "../lib/repo/submissions.js";
import { getUserById } from "../lib/users.js";
import { maybeAutoApprove } from "../lib/services/auto_approve.js";
import { quizScore } from "../lib/services/exam.js";
import { reportQuizScore } from "../lib/services/submission_report.js";
import { APPROVED, IN_REVIEW } from "../lib/services/submission_status.js";

export default async function answer(input, ctx) {
  const user = await currentUser(ctx);
  const submissionId = fieldInt(input, "submission_id");

  const submission = await ownSubmission(user.id, submissionId);

  const orderIndex = fieldInt(input, "order_index");
  const chosen = fieldInt(input, "answer");

  const quiz = await getQuizAt(submission.id, orderIndex);
  if (!quiz) {
    notFound("question_not_found");
  }

  if (quiz.user_answer === null || quiz.user_answer === undefined) {
    const options = getOptions(quiz);
    if (chosen < 0 || chosen >= options.length) {
      badRequest("invalid_answer", `answer must be 0..${options.length - 1}`);
    }
    const correctIndex = Number(quiz.correct_index);
    await recordQuizAnswer(quiz.id, chosen, chosen === correctIndex);
  }

  const quizzes = await listQuizzesForSubmission(submission.id);
  let current = submission;
  const review = await getReviewForSubmission(submission.id);
  const answered =
    quizzes.length > 0 &&
    quizzes.every((item) => item.user_answer !== null && item.user_answer !== undefined);
  // Late answers still report scores after teacher review begins
  const missedQuiz = review?.status === "quiz_skipped";
  if (answered && submission.status !== APPROVED && (submission.status !== IN_REVIEW || missedQuiz)) {
    // Finished exams move submissions to teacher review without automatic approval
    await updateSubmissionStatus(submission.id, IN_REVIEW);
    current = (await getSubmission(submission.id)) ?? submission;
    try {
      await maybeAutoApprove(current, quizzes, review);
    } catch (error) {
      console.error("auto approve failed", submission.id, error);
    }
    current = (await getSubmission(submission.id)) ?? current;
    // Teachers receive the quiz score
    await reportQuizResult(current, quizzes, review);
  }

  return examState(current, quizzes);
}

async function reportQuizResult(submission, quizzes, review) {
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
      quizScore(quizzes),
      review?.ai_summary ?? null,
    );
  } catch (error) {
    console.error("could not report the quiz result", submission?.id, error);
  }
}
