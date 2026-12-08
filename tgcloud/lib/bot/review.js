// Teachers choose a group before seeing its review queue

import { getGroup } from "../repo/groups.js";
import { listQuizzesForSubmission } from "../repo/quizzes.js";
import { getReviewForSubmission } from "../repo/reviews.js";
import { countPendingByGroup, listSubmissionsForReview } from "../repo/review_queue.js";
import { quizScore } from "../services/exam.js";
import { buildReportCaption } from "../services/submission_report.js";

import * as keyboards from "./keyboards.js";
import { texts } from "./texts.js";
import { sendDocument, sendPhoto, sendText } from "./_helpers.js";

// Queue batches stay within the serverless invocation limit
export const REVIEW_ITEM_LIMIT = 20;

export async function pendingCounts(groups) {
  const rows = await countPendingByGroup((groups ?? []).map((group) => group.id));
  const counts = new Map();
  for (const row of rows) counts.set(row.group_id, row.pending);
  return counts;
}

export function groupTitle(group) {
  return group?.title || texts.groupFallbackTitle(group?.id);
}

export function groupMenu(groups, counts) {
  const items = groups.map((group) => [
    group.id,
    groupTitle(group),
    counts.get(group.id) ?? 0,
  ]);
  const total = items.reduce((sum, item) => sum + item[2], 0);
  return {
    lines: texts.reviewGroupMenuLines(total),
    keyboard: keyboards.reviewGroupsKeyboard(items),
    total,
  };
}

export async function sendReviewItems(chatId, rows) {
  let sent = 0;
  for (const row of rows) {
    const { submission, assignment, user } = row;
    if (!submission || !assignment || !user) continue;

    const review = await getReviewForSubmission(submission.id);
    const group = await getGroup(assignment.group_id);
    const quizzes = await listQuizzesForSubmission(submission.id);
    const caption = await buildReportCaption(
      assignment,
      user,
      submission,
      group ? group.timezone : null,
      review?.ai_summary ?? null,
      {
        group,
        heading: null,
        score:
          review?.status === "quiz_skipped" && quizzes.length === 0
            ? { skipped: true }
            : quizScore(quizzes),
      },
    );
    const keyboard = keyboards.reviewKeyboard(submission.id);

    try {
      if (submission.file_type === "photo" && submission.file_id) {
        await sendPhoto(chatId, submission.file_id, caption, keyboard);
      } else if (submission.file_type === "document" && submission.file_id) {
        await sendDocument(chatId, submission.file_id, caption, keyboard);
      } else {
        await sendText(chatId, caption, keyboard);
      }
      sent += 1;
    } catch (error) {
      console.error("failed to render review item", submission.id, error);
      try {
        await sendText(chatId, caption, keyboard);
        sent += 1;
      } catch (fallbackError) {
        console.error("failed to render review item as text", submission.id, fallbackError);
      }
    }
  }
  return sent;
}

export async function groupQueue(group, count) {
  const rows = await listSubmissionsForReview([group.id], REVIEW_ITEM_LIMIT);
  const lines = texts.reviewGroupHeaderLines(groupTitle(group), count);
  if (count > rows.length) lines.push(...texts.reviewMorePendingLines(count - rows.length));
  return { rows, lines };
}

export async function sendGroupQueue(chatId, group, count) {
  const { rows, lines } = await groupQueue(group, count);
  await sendText(chatId, lines);
  await sendReviewItems(chatId, rows);
  return rows.length;
}
