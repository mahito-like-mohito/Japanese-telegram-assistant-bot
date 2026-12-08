// Files go directly to the teacher while the student receives only a short confirmation

import { api, InputFile } from "sdk";

import { GeminiProvider, isSupportedMimeType, mimeTypeForFilename } from "../ai/gemini.js";
import { MockAIProvider } from "../ai/mock.js";
import { loadSettings } from "../config.js";
import { textsFor } from "../bot/texts.js";
import { createReview } from "../repo/reviews.js";
import { createSubmission, getSubmissionFor, replaceSubmissionContent } from "../repo/submissions.js";
import { summarizeSubmission } from "./ai_feedback.js";
import { detectMimeType } from "./submission_file.js";
import { asIso, utcNowIso } from "../_shared.js";
import {
  buildReportCaption,
  collectSupervisorIds,
  sendSubmissionReport,
} from "./submission_report.js";
import { PENDING, isOccupied, labelFor } from "./submission_status.js";
import { rtlBlock, truncateCaption } from "../text.js";

export const PHOTO = "photo";
export const DOCUMENT = "document";

export const PHOTO_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

export class IntakeBlocked extends Error {
  constructor(status, locale = null) {
    super(status);
    this.name = "IntakeBlocked";
    this.status = status;
    this.label = labelFor(status, locale ?? "fa");
  }
}

export function isPhotoUpload(upload) {
  const contentType = String(upload?.contentType ?? "").split(";")[0].trim().toLowerCase();
  return PHOTO_MIME_TYPES.has(contentType);
}

export async function buildAiProvider() {
  const settings = await loadSettings();
  if (settings.gemini_api_key) return new GeminiProvider();
  return new MockAIProvider();
}

// Office and OpenDocument subtypes need declared metadata because their container signatures are shared
export function fileMimeType(upload) {
  const sniffed = detectMimeType(upload?.content);
  if (sniffed) return sniffed;
  const declared = String(upload?.contentType ?? "").split(";")[0].trim().toLowerCase();
  if (isSupportedMimeType(declared)) return declared;
  return mimeTypeForFilename(upload?.filename);
}

export async function intakeSubmission(submitter, assignment, group, upload, options = {}) {
  const { note = null, now = null, deferAi = false } = options;
  const moment = asIso(now) ?? utcNowIso();
  const dueAt = asIso(assignment.due_at);
  if (dueAt && dueAt < moment) {
    throw new IntakeBlocked("expired", submitter?.locale);
  }

  const existing = await getSubmissionFor(assignment.id, submitter.id);
  if (existing && isOccupied(existing.status)) {
    throw new IntakeBlocked(existing.status, submitter?.locale);
  }

  // Large files use staged AI calls after acceptance to stay within invocation limits
  const mimeType = fileMimeType(upload);
  let summary = null;
  if (!deferAi && mimeType) {
    const provider = await buildAiProvider();
    summary = await summarizeSubmission(provider, upload?.content, mimeType);
  }
  const aiSummary = summary ? summary.summary_fa : null;

  const recipients = await collectSupervisorIds(group, submitter.telegram_id);
  const caption = await buildReportCaption(
    assignment,
    submitter,
    { submitted_at: moment, transcript: note },
    group.timezone,
    aiSummary,
    { group, note, aiPending: deferAi },
  );
  const primary = recipients[0] ?? submitter.telegram_id;
  const uploaded = await uploadToTelegram(primary, upload, caption);

  let submission;
  try {
    if (existing) {
      submission = await replaceSubmissionContent(
        existing,
        uploaded.messageId,
        uploaded.fileId,
        uploaded.fileType,
        uploaded.fileSize,
        moment,
        note,
      );
    } else {
      submission = await createSubmission({
        assignmentId: assignment.id,
        userId: submitter.id,
        messageId: uploaded.messageId,
        fileId: uploaded.fileId,
        fileType: uploaded.fileType,
        fileSize: uploaded.fileSize,
        transcript: note,
        submittedAt: moment,
        status: PENDING,
      });
    }
  } catch (error) {
    const message = String(error?.message ?? "");
    if (message.includes("UNIQUE constraint failed") || message.includes("uq_assignment_user")) {
      throw new IntakeBlocked("already_submitted", submitter?.locale);
    }
    throw error;
  }

  const sourceVersion = Number(submission.content_version ?? 1);
  if (!summary) {
    await createReview(submission.id, null, deferAi ? "pending" : "failed", null, sourceVersion);
  } else {
    await createReview(
      submission.id,
      summary.summary_fa,
      "pending_confirmation",
      summary.topic,
      sourceVersion,
    );
  }

  // Primary teacher messages are stored for later caption updates
  const others = recipients.slice(1);
  try {
    await sendSubmissionReport(assignment, group, submitter, submission, aiSummary, {
      recipients: others,
      aiPending: deferAi,
      extraMessages: uploaded.messageId
        ? [{ chat_id: primary, message_id: uploaded.messageId }]
        : [],
    });
  } catch {
  // Report failures do not undo an accepted submission
  }

  await confirmSubmissionToStudent(submitter.telegram_id, assignment, submitter?.locale);

  return {
    submission,
    aiSummary,
    topic: summary ? summary.topic : null,
    aiAvailable: Boolean(summary),
    aiPending: Boolean(deferAi),
  };
}

export async function confirmSubmissionToStudent(chatId, assignment, locale = null) {
  try {
    const table = textsFor(locale);
    await api.sendMessage({
      chat_id: chatId,
      text: rtlBlock(table.submissionSentToTeacherLines(assignment.title)),
      parse_mode: "HTML",
    });
  } catch (error) {
    console.error("could not confirm the submission to the student", assignment.id, error);
  }
}

export async function uploadToTelegram(chatId, upload, caption) {
  const payload = new InputFile(upload?.content, upload?.filename ?? "file.bin", {
    type: upload?.contentType ?? null,
  });
  const text = truncateCaption(caption);

  if (isPhotoUpload(upload)) {
    const message = await api.sendPhoto({ chat_id: chatId, photo: payload, caption: text, parse_mode: "HTML" });
    const photo = Array.isArray(message?.photo) ? message.photo : null;
    if (!photo || photo.length === 0) {
      throw new Error("telegram did not return a photo for the uploaded image");
    }
    const best = photo[photo.length - 1];
    return {
      fileId: best.file_id,
      fileType: PHOTO,
      fileSize: best.file_size ?? null,
      messageId: message?.message_id ?? null,
    };
  }

  const message = await api.sendDocument({ chat_id: chatId, document: payload, caption: text, parse_mode: "HTML" });
  if (!message?.document) {
    throw new Error("telegram did not return a document for the uploaded file");
  }
  return {
    fileId: message.document.file_id,
    fileType: DOCUMENT,
    fileSize: message.document.file_size ?? null,
    messageId: message?.message_id ?? null,
  };
}
