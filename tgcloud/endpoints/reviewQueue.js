
import { currentUser, requireTeacher, superadminOf } from "../lib/api.js";
import { assignmentDict, memberLabel, submissionDict } from "../lib/presenters.js";
import { listAdminGroupsForUser } from "../lib/repo/groups.js";
import { countPendingByGroup, listSubmissionsForReview } from "../lib/repo/review_queue.js";
import { listReviewsForSubmissions } from "../lib/repo/reviews.js";

const REVIEW_LIMIT = 50;

export default async function reviewQueue(input, ctx) {
  const user = await currentUser(ctx);
  await requireTeacher(user);

  const groups = await listAdminGroupsForUser(user.id, await superadminOf(user));
  const counts = await countPendingByGroup(groups.map((group) => group.id));
  const pendingByGroup = new Map(counts.map((row) => [row.group_id, row.pending]));
  const pendingTotal = counts.reduce((sum, row) => sum + row.pending, 0);
  const groupRows = groups.map((group) => ({
    id: group.id,
    title: group.title ?? null,
    pending: pendingByGroup.get(group.id) ?? 0,
  }));

  const requested = Number(input?.group_id ?? 0);
  const selected =
    Number.isInteger(requested) && requested > 0
      ? groups.filter((group) => group.id === requested)
      : groups;

  const summaryOnly = input?.summary_only === true || input?.summary_only === 1;
  if (summaryOnly) {
    return {
      items: [],
      count: 0,
      pending_total: pendingTotal,
      groups: groupRows,
    };
  }

  const rows = await listSubmissionsForReview(
    selected.map((group) => group.id),
    REVIEW_LIMIT,
  );
  const reviews = await listReviewsForSubmissions(rows.map((row) => row.submission?.id));
  const reviewsBySubmission = new Map(reviews.map((review) => [review.submission_id, review]));
  const groupsById = new Map(groups.map((group) => [group.id, group]));

  const items = [];
  for (const row of rows) {
    const submission = row.submission;
    const assignment = row.assignment;
    const student = row.user;
    if (!submission || !assignment || !student) continue;

    const group = groupsById.get(assignment.group_id) ?? null;
    const tzName = group?.timezone ?? user.timezone;
    const review = reviewsBySubmission.get(submission.id) ?? null;
    items.push({
      submission: submissionDict(submission, tzName),
      assignment: assignmentDict(assignment, submission.status, tzName, group),
      student: {
        id: student.id,
        telegram_id: student.telegram_id,
        username: student.username ?? null,
        label: memberLabel(student),
      },
      ai_summary: review ? (review.ai_summary ?? null) : null,
      topic: review ? (review.topic ?? null) : null,
      quiz_feedback: review ? (review.feedback_fa ?? null) : null,
    });
  }

  return {
    items,
    count: items.length,
    pending_total: pendingTotal,
    groups: groupRows,
  };
}
