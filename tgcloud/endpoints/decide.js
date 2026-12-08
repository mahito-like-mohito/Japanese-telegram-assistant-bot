
import { api } from "sdk";

import {
  badRequest,
  currentUser,
  fieldInt,
  fieldStr,
  forbidden,
  requireTeacher,
} from "../lib/api.js";
import { submissionDict } from "../lib/presenters.js";
import { getAssignment } from "../lib/repo/assignments.js";
import { getGroup } from "../lib/repo/groups.js";
import { userCanManageSubmission } from "../lib/repo/review_queue.js";
import { getReviewForSubmission, updateReviewStatus } from "../lib/repo/reviews.js";
import { getSubmission, updateSubmissionStatus } from "../lib/repo/submissions.js";
import { APPROVED, REVISION } from "../lib/services/submission_status.js";
import { esc, rtlBlock } from "../lib/text.js";
import { fill, textsFor } from "../lib/bot/texts.js";
import { getUserById } from "../lib/users.js";

const APPROVE = "approve";
const RETURN = "return";
const ACTIONS = [APPROVE, RETURN];
const MAX_NOTE_LENGTH = 500;

export default async function decide(input, ctx) {
  const reviewer = await currentUser(ctx);
  const groupIds = await requireTeacher(reviewer);
  const submissionId = fieldInt(input, "submission_id");

  if (!(await userCanManageSubmission(submissionId, groupIds))) {
    forbidden("not_your_group", "this submission is not in a group you manage");
  }

  const action = fieldStr(input, "action");
  if (!ACTIONS.includes(action)) {
    badRequest("invalid_action", `action must be one of ${ACTIONS}`);
  }
  const note = fieldStr(input, "note", false, MAX_NOTE_LENGTH);

  const submission = await getSubmission(submissionId);
  if (!submission) {
    // Submissions outside teacher groups are treated as missing
    forbidden("not_your_group", "this submission is not in a group you manage");
  }

  const assignment = await getAssignment(submission.assignment_id);
  const title = assignment ? assignment.title : "";

  const status = action === APPROVE ? APPROVED : REVISION;
  const student = await getUserById(submission.user_id);
  const lines = decisionLines(status, title, note, student?.locale);

  if (submission.status === status) {
    const current = (await getSubmission(submissionId)) ?? submission;
    const tzName = await timezoneOf(assignment, reviewer.timezone);
    return {
      submission: submissionDict(current, tzName),
      status,
      student_notified: false,
    };
  }

  await updateSubmissionStatus(submissionId, status);

  const review = await getReviewForSubmission(submissionId);
  if (review) {
    // An empty note preserves previous feedback
    await updateReviewStatus(review.id, status, note ?? undefined, reviewer.id);
  }

  const notified = student ? await notifyStudent(student.telegram_id, lines) : false;
  const current = (await getSubmission(submissionId)) ?? submission;
  const tzName = await timezoneOf(assignment, reviewer.timezone);
  return {
    submission: submissionDict(current, tzName),
    status,
    student_notified: notified,
  };
}

function decisionLines(status, title, note, locale = "fa") {
  const table = textsFor(locale);
  const lines = status === APPROVED ? table.STUDENT_APPROVED_LINES : table.STUDENT_REVISION_LINES;
  const all = title ? [`<b>${esc(title)}</b>`, "", ...lines] : [...lines];
  if (note) all.push("", fill(table.TEACHER_NOTE_LINE, { note: esc(note) }));
  return all;
}

async function timezoneOf(assignment, fallback) {
  if (!assignment) return fallback;
  const group = await getGroup(assignment.group_id);
  return group ? group.timezone : fallback;
}

// Teacher decisions are recorded even when the student blocked the bot
async function notifyStudent(telegramId, lines) {
  try {
    await api.sendMessage({
      chat_id: telegramId,
      text: rtlBlock(lines),
      parse_mode: "HTML",
    });
  } catch (error) {
    console.error("could not notify student", telegramId, error);
    return false;
  }
  return true;
}
