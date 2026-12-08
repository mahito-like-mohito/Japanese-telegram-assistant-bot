
import { currentUser, fieldInt, notFound, visibleAssignment } from "../lib/api.js";
import { assignmentDict, submissionDict } from "../lib/presenters.js";
import { getAssignment } from "../lib/repo/assignments.js";
import { getGroup } from "../lib/repo/groups.js";
import { getMember } from "../lib/repo/members.js";
import { quizStateForUser } from "../lib/repo/quizzes.js";
import { getReviewForSubmission } from "../lib/repo/reviews.js";
import { getSubmissionFor } from "../lib/repo/submissions.js";
import { utcnow } from "../lib/services/assignments.js";
import { isTeacherRole } from "../lib/services/roles.js";
import { isOccupied } from "../lib/services/submission_status.js";

export default async function assignment(input, ctx) {
  const user = await currentUser(ctx);
  const assignmentId = fieldInt(input, "id");

  let found;
  let teacherView = false;
  try {
    found = await visibleAssignment(user.id, assignmentId);
  } catch {
    const raw = await getAssignment(assignmentId);
    if (!raw) notFound("assignment_not_found");
    const member = await getMember(raw.group_id, user.id);
    if (!member || !isTeacherRole(member.role)) notFound("assignment_not_found");
    found = raw;
    teacherView = true;
  }
  const group = await getGroup(found.group_id);
  const tzName = group ? group.timezone : user.timezone;

  const submission = teacherView ? null : await getSubmissionFor(found.id, user.id);
  const status = submission ? submission.status : null;

  const payload = assignmentDict(found, status, tzName, group);
  payload.teacher_view = teacherView;
  payload.can_submit = teacherView ? false : !isPast(found.due_at) && !isOccupied(status);

  let submissionPayload = null;
  let reviewPayload = null;
  if (submission) {
    const quizzes = await quizStateForUser(user.id, [found.id]);
    if (quizzes[found.id]) {
      payload.quiz = quizzes[found.id];
    }

    submissionPayload = submissionDict(submission, tzName);
    const review = await getReviewForSubmission(submission.id);
    if (review) {
      reviewPayload = {
        status: review.status,
        ai_summary: review.ai_summary ?? null,
        topic: review.topic ?? null,
        feedback_fa: review.feedback_fa ?? null,
      };
    }
  }

  return { assignment: payload, submission: submissionPayload, review: reviewPayload };
}

function isPast(dueAt) {
  const due = new Date(String(dueAt)).getTime();
  const now = new Date(utcnow()).getTime();
  if (Number.isNaN(due)) return true;
  return due < now;
}
