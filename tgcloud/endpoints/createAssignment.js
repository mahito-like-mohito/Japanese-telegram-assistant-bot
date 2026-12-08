
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_ASSIGNMENT_UPLOAD_BYTES,
  badRequest,
  conflict,
  currentUser,
  loadGroup,
  notFound,
  requireTeacher,
  tooLarge,
  unavailable,
} from "../lib/api.js";
import { base64Decode } from "../lib/ai/base64.js";
import { assignmentDict } from "../lib/presenters.js";
import {
  ASSIGNMENT_UPLOAD_KIND,
  acceptAssignmentUpload,
  claimAssignmentUpload,
  countAssignmentUploadChunks,
  createAssignment,
  createAssignmentUpload,
  getAssignment,
  getAssignmentBySourceUpload,
  getAssignmentUpload,
  getAssignmentUploadChunk,
  releaseAssignmentUploadCompletion,
  saveAssignmentUploadChunk,
  setAssignmentUploadReceipt,
} from "../lib/repo/assignments.js";
import { broadcastAssignment } from "../lib/services/broadcast.js";
import { scheduleForAssignment } from "../lib/services/reminders.js";
import { encode, isValid, normalize } from "../lib/services/reminder_slots.js";
import { DateRange, endOfDayUtc } from "../lib/services/schedule_window.js";
import { todayIn } from "../lib/time.js";
import { uploadToTelegram } from "../lib/services/webapp_intake.js";
import { fill, textsFor } from "../lib/bot/texts.js";
import { esc } from "../lib/text.js";

export const MAX_ASSIGNMENT_DAYS = 31;
const MAX_FILENAME_LENGTH = 255;

export default async function createAssignmentEndpoint(input, ctx) {
  const teacher = await currentUser(ctx);
  const groupIds = await requireTeacher(teacher);
  const action = String(input?.action ?? "").trim().toLowerCase();

  if (action === "attachment_chunk") {
    return await storeAttachmentChunk(input, teacher, groupIds);
  }
  if (action === "attachment_complete") {
    return await completeAttachmentUpload(input, teacher, groupIds);
  }
  if (action) {
    badRequest("invalid_upload_action", "unknown upload action");
  }

  return await createNormalAssignment(input, teacher, groupIds);
}

async function createNormalAssignment(input, teacher, groupIds) {
  const fields = readFields(input);
  const prepared = await prepareAssignment(fields, groupIds);

  let fileId = null;
  let fileType = null;
  const upload = readUpload(input);
  if (upload) {
    const uploaded = await uploadAttachmentToTeacher(teacher, fields, upload);
    fileId = uploaded.fileId;
    fileType = uploaded.fileType;
  }

  const assignment = await createAssignment({
    groupId: prepared.group.id,
    title: fields.title,
    description: fields.description || null,
    fileId,
    fileType,
    startsOn: prepared.window.start,
    endsOn: prepared.window.end,
    dueAt: prepared.dueAt,
    reminderSlots: prepared.reminderSlots,
    isRecurring: false,
    recurrenceRule: null,
    createdBy: teacher.id,
  });

  const result = await publishAssignment(assignment, prepared.group);
  return {
    assignment: assignmentDict(assignment, null, prepared.group.timezone, prepared.group),
    reminder_count: result.reminders.length,
    reminders_scheduled: result.remindersScheduled,
    group_sent: Boolean(result.groupSent),
  };
}

async function storeAttachmentChunk(input, teacher, groupIds) {
  const fields = readFields(input);
  await prepareAssignment(fields, groupIds);
  const metadata = readAttachmentMetadata(input);
  const payload = attachmentPayload(fields, metadata.chunkSize);

  const upload = await createAssignmentUpload({
    uploadId: metadata.uploadId,
    userId: teacher.id,
    filename: metadata.filename,
    mimeType: metadata.mimeType,
    fileSize: metadata.fileSize,
    totalChunks: metadata.totalChunks,
    payload,
  });
  assertOwnedAssignmentUpload(upload, teacher);

  const storedPayload = parseUploadPayload(upload.payload_json);
  if (!sameAttachmentPayload(storedPayload, payload)) {
    conflict("upload_metadata_mismatch", "the upload metadata does not match the first chunk");
  }
  if (
    Number(upload.file_size) !== metadata.fileSize ||
    Number(upload.total_chunks) !== metadata.totalChunks ||
    String(upload.filename) !== metadata.filename ||
    String(upload.mime_type) !== metadata.mimeType
  ) {
    conflict("upload_metadata_mismatch", "the upload metadata does not match the first chunk");
  }
  if (String(upload.state ?? "uploading") !== "uploading") {
    conflict("upload_not_accepting_chunks", "the upload no longer accepts file chunks");
  }

  const existingChunk = await getAssignmentUploadChunk(metadata.uploadId, metadata.chunkIndex);
  if (existingChunk && String(existingChunk.data) !== metadata.raw) {
    conflict("upload_chunk_mismatch", "the repeated chunk does not match the stored bytes");
  }

  const received = await saveAssignmentUploadChunk(
    metadata.uploadId,
    metadata.chunkIndex,
    metadata.raw,
  );
  const storedChunk = await getAssignmentUploadChunk(metadata.uploadId, metadata.chunkIndex);
  if (!storedChunk || String(storedChunk.data) !== metadata.raw) {
    conflict("upload_chunk_mismatch", "the repeated chunk does not match the stored bytes");
  }
  const current = await getAssignmentUpload(metadata.uploadId);
  if (!current || String(current.state ?? "uploading") !== "uploading") {
    conflict("upload_not_accepting_chunks", "the upload no longer accepts file chunks");
  }

  return {
    upload_id: metadata.uploadId,
    received_chunks: received,
    total_chunks: metadata.totalChunks,
    complete: received === metadata.totalChunks,
  };
}

async function completeAttachmentUpload(input, teacher, groupIds) {
  const uploadId = readUploadId(input);
  const upload = await getAssignmentUpload(uploadId);
  assertOwnedAssignmentUpload(upload, teacher);

  if (String(upload.state ?? "uploading") === "canceled") {
    conflict("upload_canceled", "the upload was canceled");
  }

  const payload = parseUploadPayload(upload.payload_json);
  if (!payload || typeof payload !== "object") {
    badRequest("invalid_upload_payload", "the assignment upload payload is invalid");
  }
  const fields = readFields(payload);
  const prepared = await prepareAssignment(fields, groupIds);

  // A unique source upload makes completion idempotent and recoverable after a lost response
  let existing = await getAssignmentBySourceUpload(uploadId);
  if (!existing && Number(upload.assignment_id) > 0) {
    existing = await getAssignment(Number(upload.assignment_id));
  }
  if (existing) {
    await acceptAssignmentUpload(uploadId, existing.id);
    return await completedUploadResult(existing, prepared.group, uploadId);
  }

  const completionToken = `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  const staleBefore = new Date(Date.now() - 120000).toISOString();
  const claim = await claimAssignmentUpload(uploadId, completionToken, staleBefore);
  if (!claim.claimed) {
    const current = claim.upload;
    const concurrent = await getAssignmentBySourceUpload(uploadId);
    if (concurrent) {
      await acceptAssignmentUpload(uploadId, concurrent.id);
      return await completedUploadResult(concurrent, prepared.group, uploadId);
    }
    if (String(current?.state ?? "") === "canceled") {
      conflict("upload_canceled", "the upload was canceled");
    }
    conflict("upload_in_progress", "another request is completing this upload");
  }

  try {
    const claimedUpload = claim.upload ?? upload;
    await ensureAssignmentUploadComplete(claimedUpload);
    // Original bytes go directly to Telegram and temporary chunks are never exposed
    const content = await assembleAssignmentUpload(claimedUpload, payload);
    let fileId = null;
    let fileType = "document";
    const savedReceipt = readUploadReceipt(claimedUpload);
    const savedFile = savedReceipt?.file ?? null;

    if (savedFile?.file_id) {
      fileId = String(savedFile.file_id);
      fileType = String(savedFile.file_type ?? "document");
    } else {
      const uploaded = await uploadAttachmentToTeacher(teacher, fields, {
        content,
        filename: String(claimedUpload.filename),
        contentType: String(claimedUpload.mime_type),
      });
      fileId = uploaded.fileId;
      fileType = uploaded.fileType;
      await setAssignmentUploadReceipt(uploadId, {
        file: {
          file_id: fileId,
          file_type: fileType,
          message_id: uploaded.messageId ?? null,
        },
      });
    }

    const assignment = await createAssignment({
      groupId: prepared.group.id,
      title: fields.title,
      description: fields.description || null,
      fileId,
      fileType,
      startsOn: prepared.window.start,
      endsOn: prepared.window.end,
      dueAt: prepared.dueAt,
      reminderSlots: prepared.reminderSlots,
      isRecurring: false,
      recurrenceRule: null,
      createdBy: teacher.id,
      sourceUploadId: uploadId,
    });

    const published = await publishAssignment(assignment, prepared.group);
    await acceptAssignmentUpload(uploadId, assignment.id);

    return {
      assignment: assignmentDict(assignment, null, prepared.group.timezone, prepared.group),
      reminder_count: published.reminders.length,
      reminders_scheduled: published.remindersScheduled,
      group_sent: Boolean(published.groupSent),
      upload_id: uploadId,
    };
  } catch (error) {
    await releaseAssignmentUploadCompletion(uploadId, completionToken);
    throw error;
  }
}

function readUploadReceipt(upload) {
  const raw = upload?.telegram_receipt;
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

async function completedUploadResult(assignment, group, uploadId) {
  return {
    assignment: assignmentDict(assignment, null, group.timezone, group),
    reminder_count: 0,
    reminders_scheduled: true,
    group_sent: true,
    upload_id: uploadId,
  };
}

async function uploadAttachmentToTeacher(teacher, fields, upload) {
  try {
    return await uploadToTelegram(
      Number(teacher.telegram_id),
      upload,
      fill(textsFor(teacher.locale).ATTACHMENT_CAPTION, { title: esc(fields.title) }),
    );
  } catch (error) {
    console.error("assignment attachment upload failed", teacher.id, error);
    unavailable(
      "attachment_upload_failed",
      "the attachment could not be uploaded to Telegram",
    );
  }
}

async function publishAssignment(assignment, group) {
  // Reminder failures do not turn an already stored assignment into a network failure
  let reminders = [];
  let remindersScheduled = true;
  try {
    reminders = await scheduleForAssignment(assignment, group.timezone);
  } catch (error) {
    remindersScheduled = false;
    console.error("assignment reminders could not be scheduled", assignment.id, error);
  }

  const result = await broadcastAssignment(assignment, group);
  if (!result.groupSent) {
    // Announcement failures leave the stored assignment and reminders intact
    console.warn("assignment created but group announce failed", assignment.id, group.chat_id);
  }
  return {
    reminders,
    remindersScheduled,
    groupSent: Boolean(result.groupSent),
  };
}

async function prepareAssignment(fields, groupIds) {
  const groupId = groupIdOf(fields.group_id);
  if (!groupIds.includes(groupId)) {
    badRequest("not_your_group", "you do not manage this group");
  }
  const group = await loadGroup(groupId);

  const startsOn = parseIsoDate(fields.starts_on);
  const endsOn = parseIsoDate(fields.ends_on);
  if (fields.ends_on < fields.starts_on) {
    badRequest("invalid_range", "ends_on must be on or after starts_on");
  }
  // Past ranges are rejected because their deadlines have already expired
  const today = todayIn(group.timezone);
  if (fields.ends_on < today) {
    badRequest("invalid_range", "ends_on must be today or in the future");
  }

  // Bounded windows keep reminder plans within serverless limits
  const window = new DateRange(startsOn, endsOn);
  if (window.days > MAX_ASSIGNMENT_DAYS) {
    badRequest(
      "invalid_range",
      `the assignment window must be at most ${MAX_ASSIGNMENT_DAYS} days`,
    );
  }
  const dueAt = endOfDayUtc(window.end, group.timezone);

  const slots = normalize(parseSlots(fields.reminder_slots));
  if (slots.length === 0) {
    badRequest("no_reminder_slots", "at least one reminder slot is required");
  }

  return {
    group,
    window,
    dueAt,
    reminderSlots: encode(slots),
  };
}

function readFields(input) {
  const fields = {
    group_id: textOf(input?.group_id),
    title: textOf(input?.title),
    description: textOf(input?.description),
    starts_on: textOf(input?.starts_on),
    ends_on: textOf(input?.ends_on),
    reminder_slots: slotsText(input?.reminder_slots),
  };

  for (const name of ["group_id", "title", "starts_on", "ends_on"]) {
    if (!fields[name]) {
      badRequest("missing_field", `${name} is required`);
    }
  }
  if (!/^\d+$/.test(fields.group_id)) {
    badRequest("invalid_field", "group_id must be an integer");
  }
  if (fields.title.length > MAX_TITLE_LENGTH) {
    badRequest("field_too_long", `title must be at most ${MAX_TITLE_LENGTH} characters`);
  }
  if (fields.description && fields.description.length > MAX_DESCRIPTION_LENGTH) {
    badRequest(
      "field_too_long",
      `description must be at most ${MAX_DESCRIPTION_LENGTH} characters`,
    );
  }
  if (!parseIsoDate(fields.starts_on)) {
    badRequest("invalid_date", "starts_on must be an ISO date (YYYY-MM-DD)");
  }
  if (!parseIsoDate(fields.ends_on)) {
    badRequest("invalid_date", "ends_on must be an ISO date (YYYY-MM-DD)");
  }
  return fields;
}

function textOf(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  badRequest("invalid_field", "field must be a string");
  return "";
}

function slotsText(value) {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean).join(",");
  }
  return String(value).trim();
}

function groupIdOf(value) {
  if (!/^\d+$/.test(String(value))) {
    badRequest("invalid_field", "group_id must be an integer");
  }
  return Number(value);
}

function parseSlots(raw) {
  const keys = String(raw ?? "")
    .split(",")
    .map((key) => key.trim())
    .filter((key) => key !== "");
  if (keys.some((key) => !isValid(key))) {
    badRequest("invalid_slot", `unknown reminder slot in ${keys}`);
  }
  return keys;
}

function parseIsoDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function readUpload(input) {
  const raw = input?.file_base64;
  if (raw === null || raw === undefined || String(raw).trim() === "") return null;
  const content = base64Decode(String(raw));
  if (content.length === 0) {
    badRequest("empty_file", "the uploaded file is empty");
  }
  if (content.length > MAX_ASSIGNMENT_UPLOAD_BYTES) {
    tooLarge("file_too_large", `maximum upload size is ${MAX_ASSIGNMENT_UPLOAD_BYTES} bytes`);
  }
  const filename = String(input?.filename ?? "").trim() || "attachment";
  const contentType = String(input?.mime_type ?? "").trim() || "application/octet-stream";
  return { content, filename, contentType };
}

function readAttachmentMetadata(input) {
  const uploadId = readUploadId(input);
  const chunkIndex = readInteger(input, "chunk_index");
  const totalChunks = readInteger(input, "total_chunks");
  const fileSize = readInteger(input, "file_size");
  const chunkSize = readInteger(input, "chunk_size");
  const filename = String(input?.filename ?? "").trim().slice(0, MAX_FILENAME_LENGTH) || "attachment";
  const mimeType = String(input?.mime_type ?? "").trim() || "application/octet-stream";
  const raw = String(input?.chunk_base64 ?? "").trim();

  if (fileSize <= 0) {
    badRequest("invalid_upload_chunk", "file_size must be positive");
  }
  if (fileSize > MAX_ASSIGNMENT_UPLOAD_BYTES) {
    tooLarge("file_too_large", `maximum upload size is ${MAX_ASSIGNMENT_UPLOAD_BYTES} bytes`);
  }
  if (chunkSize <= 0) {
    badRequest("invalid_upload_chunk", "chunk_size must be positive");
  }
  const expectedChunks = Math.ceil(fileSize / chunkSize);
  if (totalChunks <= 0 || totalChunks !== expectedChunks || chunkIndex >= totalChunks) {
    badRequest("invalid_upload_chunk", "the upload chunk metadata is invalid");
  }
  if (!raw) {
    badRequest("missing_file", "the upload chunk is empty");
  }

  const content = base64Decode(raw);
  const expectedSize = chunkIndex === totalChunks - 1
    ? fileSize - chunkIndex * chunkSize
    : chunkSize;
  if (content.length !== expectedSize) {
    badRequest("invalid_upload_chunk", "the upload chunk has the wrong size");
  }

  return {
    uploadId,
    chunkIndex,
    totalChunks,
    fileSize,
    chunkSize,
    filename,
    mimeType,
    raw,
  };
}

function readUploadId(input) {
  const uploadId = String(input?.upload_id ?? "").trim();
  if (!/^[A-Za-z0-9_-]{8,96}$/.test(uploadId)) {
    badRequest("invalid_upload_id", "the upload id is invalid");
  }
  return uploadId;
}

function readInteger(input, name) {
  const raw = input?.[name];
  if (raw === null || raw === undefined || raw === "") {
    badRequest("invalid_upload_chunk", `${name} must be a non-negative integer`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    badRequest("invalid_upload_chunk", `${name} must be a non-negative integer`);
  }
  return value;
}

function attachmentPayload(fields, chunkSize) {
  return {
    group_id: fields.group_id,
    title: fields.title,
    description: fields.description,
    starts_on: fields.starts_on,
    ends_on: fields.ends_on,
    reminder_slots: fields.reminder_slots,
    chunk_size: chunkSize,
  };
}

function parseUploadPayload(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw ?? ""));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function sameAttachmentPayload(left, right) {
  if (!left || !right) return false;
  for (const name of [
    "group_id",
    "title",
    "description",
    "starts_on",
    "ends_on",
    "reminder_slots",
  ]) {
    if (String(left[name] ?? "") !== String(right[name] ?? "")) return false;
  }
  return Number(left.chunk_size) === Number(right.chunk_size);
}

function assertOwnedAssignmentUpload(upload, teacher) {
  if (
    !upload ||
    String(upload.kind ?? "submission") !== ASSIGNMENT_UPLOAD_KIND ||
    Number(upload.user_id) !== Number(teacher.id)
  ) {
    notFound("upload_not_found");
  }
}

async function ensureAssignmentUploadComplete(upload) {
  const count = await countAssignmentUploadChunks(String(upload.upload_id));
  const totalChunks = Number(upload.total_chunks);
  if (count !== totalChunks) {
    conflict("upload_incomplete", "not every file chunk has been received");
  }
}

async function assembleAssignmentUpload(upload, payload) {
  const uploadId = String(upload.upload_id);
  await ensureAssignmentUploadComplete(upload);
  const totalChunks = Number(upload.total_chunks);
  const fileSize = Number(upload.file_size);
  const chunkSize = Number(payload?.chunk_size);
  const total = new Uint8Array(fileSize);
  let offset = 0;

  // Chunks are read individually to avoid the production result size limit
  for (let index = 0; index < totalChunks; index += 1) {
    const chunk = await getAssignmentUploadChunk(uploadId, index);
    if (!chunk) {
      conflict("upload_incomplete", "one file chunk is missing");
    }
    const content = base64Decode(String(chunk.data));
    if (Number.isSafeInteger(chunkSize) && chunkSize > 0) {
      const expectedSize = index === totalChunks - 1
        ? fileSize - index * chunkSize
        : chunkSize;
      if (content.length !== expectedSize) {
        conflict("upload_incomplete", "the received file size does not match the upload");
      }
    }
    if (offset + content.length > fileSize) {
      conflict("upload_incomplete", "the received file size does not match the upload");
    }
    total.set(content, offset);
    offset += content.length;
  }
  if (offset !== fileSize) {
    conflict("upload_incomplete", "the received file size does not match the upload");
  }
  return total;
}
