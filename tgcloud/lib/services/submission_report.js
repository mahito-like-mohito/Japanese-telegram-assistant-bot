// Every delivered file identifies its student and assignment

import { api } from "sdk";

import { loadSettings } from "../config.js";
import { getGroupAdminUsers } from "../repo/members.js";
import { getReportMessages, setReportMessages } from "../repo/submissions.js";
import { CAPTION_LIMIT, esc, rtlBlock, truncateCaption } from "../text.js";
import { fill, textsFor } from "../bot/texts.js";
import { formatTehran } from "./assignments.js";
import { faNum } from "./exam.js";

export const NO_SUMMARY = "خلاصهٔ بررسی هوش مصنوعی در دسترس نیست.";
export const AI_PENDING = "خلاصهٔ بررسی هوش مصنوعی در حال آماده‌سازی است.";

// Telegram captions are limited to 1024 characters
const MAX_NOTE_LENGTH = 180;
const MAX_SUMMARY_LENGTH = 300;

export async function buildReportCaption(
  assignment,
  submitter,
  submission,
  tzName,
  aiSummary,
  { group = null, note = null, heading = "تحویل تکلیف جدید", score = null, aiPending = false } = {},
) {
  const head = [];
  if (heading) {
    head.push(`<b>${esc(heading)}</b>`, "");
  }
  head.push(
    `<b>دانش‌آموز:</b> ${userLabel(submitter)}`,
    `<b>تکلیف:</b> ${esc(assignment.title)}`,
  );

  if (group && group.title) {
    head.push(`<b>گروه:</b> ${esc(group.title)}`);
  }

  const studentNote = note ?? submission?.transcript ?? null;
  const flexible = [];
  if (studentNote) {
    flexible.push(`<b>پیام دانش‌آموز:</b> ${esc(clip(studentNote, MAX_NOTE_LENGTH))}`);
  }
  const levelLine = buildLevelLine(score?.level);
  if (levelLine) {
    flexible.push(levelLine);
  }
  const scoreLine = buildScoreLine(score);
  if (scoreLine) {
    flexible.push(scoreLine);
  }
  const summaryText = aiSummary
    ? esc(clip(aiSummary, MAX_SUMMARY_LENGTH))
    : aiPending
      ? AI_PENDING
      : NO_SUMMARY;
  flexible.push(`<b>خلاصهٔ بررسی:</b> ${summaryText}`);

  const timeLine = `<b>زمان دریافت فایل:</b> ${await formatTehran(submission.submitted_at, tzName)}`;

  // Optional sections are removed before cutting text because broken HTML tags invalidate captions
  const lines = [...head];
  for (const line of flexible) {
    if (rtlBlock([...lines, line, timeLine]).length > CAPTION_LIMIT) continue;
    lines.push(line);
  }
  lines.push(timeLine);
  return rtlBlock(lines);
}

function buildLevelLine(level) {
  if (!level) return null;
  const label = textsFor("fa").levelLabel(String(level));
  return `<b>سطح آزمون:</b> ${esc(label)}`;
}

function buildScoreLine(score) {
  if (!score) return null;
  if (score.skipped) {
    return "<b>امتیاز آزمون:</b> دانش‌آموز امتحان نداد";
  }
  const correct = Number(score.correct ?? 0);
  const total = Number(score.total ?? 0);
  if (total <= 0) return null;
  return `<b>امتیاز آزمون:</b> ${faNum(correct)} از ${faNum(total)} پاسخ درست`;
}

export function buildAttachmentCaption(assignment, group, locale = "fa") {
  const table = textsFor(locale);
  const lines = [fill(table.ATTACHMENT_CAPTION, { title: esc(assignment.title) })];
  if (group && group.title) {
    lines.push(fill(table.ATTACHMENT_GROUP_LINE, { group: esc(group.title) }));
  }
  return rtlBlock(lines);
}

export async function collectSupervisorIds(group, excludeTelegramId = null) {
  const ids = [];

  for (const admin of await getGroupAdminUsers(group.id)) {
    ids.push(admin.telegram_id);
  }

  const settings = await loadSettings();
  ids.push(...(settings.adminIds ?? []));

  const unique = [];
  for (const telegramId of ids) {
    if (telegramId === excludeTelegramId) continue;
    if (!unique.includes(telegramId)) unique.push(telegramId);
  }
  return unique;
}

export async function sendFileToChat(chatId, file, caption) {
  if (file?.file_type === "photo" && file.file_id) {
    return await api.sendPhoto({
      chat_id: chatId,
      photo: file.file_id,
      caption: truncateCaption(caption),
      parse_mode: "HTML",
    });
  }
  if (file?.file_type === "document" && file.file_id) {
    return await api.sendDocument({
      chat_id: chatId,
      document: file.file_id,
      caption: truncateCaption(caption),
      parse_mode: "HTML",
    });
  }
  return await api.sendMessage({ chat_id: chatId, text: caption, parse_mode: "HTML" });
}

// Photos and documents require matching Telegram methods
export async function sendAssignmentFileToChat(chatId, assignment, caption) {
  if (assignment?.file_type === "photo" && assignment.file_id) {
    return await api.sendPhoto({
      chat_id: chatId,
      photo: assignment.file_id,
      caption: truncateCaption(caption),
      parse_mode: "HTML",
    });
  }
  if (assignment?.file_type === "document" && assignment.file_id) {
    return await api.sendDocument({
      chat_id: chatId,
      document: assignment.file_id,
      caption: truncateCaption(caption),
      parse_mode: "HTML",
    });
  }
  throw new Error("unsupported assignment file type");
}

export async function sendSubmissionReport(
  assignment,
  group,
  submitter,
  submission,
  aiSummary,
  options = {},
) {
  const recipients = options.recipients ?? (await collectSupervisorIds(group, submitter.telegram_id));
  const caption = await buildReportCaption(
    assignment,
    submitter,
    submission,
    group.timezone,
    aiSummary,
    { group, ...options },
  );

  let delivered = 0;
  let failed = 0;
  const messages = [];

  for (const telegramId of recipients) {
    try {
      const message = await sendFileToChat(telegramId, submission, caption);
      if (message?.message_id) {
        messages.push({ chat_id: telegramId, message_id: message.message_id });
      }
      delivered += 1;
    } catch {
      failed += 1;
    }
  }

  // Teacher captions are updated in place so quiz results do not create extra messages
  const sent = [...(options.extraMessages ?? []), ...messages];
  if (submission?.id && sent.length > 0) {
    try {
      await setReportMessages(
        submission.id,
        sent,
        Number(submission.content_version ?? 1),
      );
    } catch (error) {
      console.error("could not store the report message ids", submission.id, error);
    }
  }

  return { delivered, failed, recipients: recipients.length, messages: sent };
}

export async function sendQuizResultToSupervisors(
  assignment,
  group,
  submitter,
  submission,
  score,
  aiSummary = null,
) {
  const recipients = await collectSupervisorIds(group, submitter.telegram_id);
  const caption = await buildReportCaption(
    assignment,
    submitter,
    submission,
    group.timezone,
    aiSummary,
    { group, heading: "نتیجهٔ آزمون تکلیف", score },
  );

  for (const telegramId of recipients) {
    try {
      await api.sendMessage({ chat_id: telegramId, text: caption, parse_mode: "HTML" });
    } catch (error) {
      console.error("could not send the quiz result", submission?.id, error);
    }
  }
}

// Large file summaries update captions in a later serverless invocation
export async function updateSubmissionReportCaption(
  assignment,
  group,
  submitter,
  submission,
  aiSummary,
  options = {},
) {
  const messages = Array.isArray(options.messages)
    ? options.messages
    : await getReportMessages(submission.id);
  if (messages.length === 0) return { updated: 0, total: 0 };
  const caption = await buildReportCaption(
    assignment,
    submitter,
    submission,
    group.timezone,
    aiSummary,
    { group, ...options },
  );
  let updated = 0;
  for (const message of messages) {
    try {
      await api.editMessageCaption({
        chat_id: message.chat_id,
        message_id: message.message_id,
        caption: truncateCaption(caption),
        parse_mode: "HTML",
      });
      updated += 1;
    } catch (error) {
      console.error("could not edit the report caption", message?.chat_id, error);
    }
  }
  return { updated, total: messages.length };
}

export async function reportQuizScore(
  assignment,
  group,
  submitter,
  submission,
  score,
  aiSummary = null,
) {
  const messages = await getReportMessages(submission.id);
  if (messages.length === 0) {
    await sendQuizResultToSupervisors(assignment, group, submitter, submission, score, aiSummary);
    return 0;
  }

  const caption = await buildReportCaption(
    assignment,
    submitter,
    submission,
    group.timezone,
    aiSummary,
    { group, score },
  );

  let updated = 0;
  for (const message of messages) {
    try {
      await api.editMessageCaption({
        chat_id: message.chat_id,
        message_id: message.message_id,
        caption: truncateCaption(caption),
        parse_mode: "HTML",
      });
      updated += 1;
    } catch (error) {
      console.error("could not edit the report caption", message?.chat_id, error);
    }
  }

  if (updated === 0) {
    await sendQuizResultToSupervisors(assignment, group, submitter, submission, score, aiSummary);
  }
  return updated;
}

export function userLabel(user) {
  if (!user) return "—";
  const name = String(user.first_name ?? "").trim();
  if (name) return esc(name);
  if (user.username) return `@${esc(user.username)}`;
  return "دانش‌آموز";
}

function clip(text, limit) {
  const value = String(text ?? "").trim();
  if (value.length <= limit) return value;
  return `${value.slice(0, limit).trimEnd()}…`;
}
