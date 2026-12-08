
import {
  adminGroupIds,
  currentUser,
  fieldInt,
  fieldStr,
  notFound,
  superadminOf,
  unavailable,
} from "../lib/api.js";
import { getAssignment } from "../lib/repo/assignments.js";
import { getGroup } from "../lib/repo/groups.js";
import { userCanManageSubmission } from "../lib/repo/review_queue.js";
import { getReviewForSubmission } from "../lib/repo/reviews.js";
import { getSubmission } from "../lib/repo/submissions.js";
import {
  buildReportCaption,
  sendFileToChat,
} from "../lib/services/submission_report.js";
import { getUserById } from "../lib/users.js";
import { botInfo } from "../lib/bot/_helpers.js";

const KIND_SUBMISSION = "submission";

export default async function sendFile(input, ctx) {
  const user = await currentUser(ctx);
  const kind = fieldStr(input, "kind");
  const id = fieldInt(input, "id");

  const target = await resolveTarget(kind, id, user);
  const caption = await captionFor(target);

  let message;
  try {
    message = await sendFileToChat(user.telegram_id, target.file, caption);
  } catch (error) {
    console.error("could not send the file to the user chat", kind, id, error);
    unavailable("file_unavailable", "telegram did not accept this file");
  }

  const messageId = message?.message_id ?? null;
  let bot = { id: null, username: null };
  try {
    bot = await botInfo();
  } catch (error) {
    // Delivered files are not sent again when only the direct link is missing
    console.error("could not read the bot identity after sending the file", error);
  }
  return {
    message_id: messageId,
    chat_id: user.telegram_id,
    link: messageId && bot.id ? `tg://openmessage?user_id=${bot.id}&message_id=${messageId}` : null,
    web_link:
      messageId && bot.username ? `https://t.me/${bot.username}/${messageId}` : null,
  };
}

// Only owners and teachers can access files while everyone else receives not found
async function resolveTarget(kind, id, user) {
  if (kind === KIND_SUBMISSION) {
    const submission = await getSubmission(id);
    if (!submission || !submission.file_id) {
      notFound("file_not_found");
    }
    const superadmin = await superadminOf(user);
    if (submission.user_id !== user.id && !superadmin) {
      const groupIds = await adminGroupIds(user);
      if (!(await userCanManageSubmission(submission.id, groupIds))) {
        notFound("file_not_found");
      }
    }
    const assignment = await getAssignment(submission.assignment_id);
    const group = assignment ? await getGroup(assignment.group_id) : null;
    const submitter = await getUserById(submission.user_id);
    return { kind, file: submission, assignment, group, submitter };
  }

  notFound("file_not_found");
  return null;
}

async function captionFor(target) {
  const { file, assignment, group, submitter } = target;
  const review = await getReviewForSubmission(file.id);
  const tzName = group ? group.timezone : "Asia/Tehran";
  return await buildReportCaption(
    assignment ?? { title: "" },
    submitter,
    file,
    tzName,
    review?.ai_summary ?? null,
    { group },
  );
}
