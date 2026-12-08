
import {
  ALLOWED_UPLOAD_CHUNK_BYTES,
  badRequest,
  conflict,
  currentUser,
  DEFERRED_AI_MIN_BYTES,
  fieldInt,
  LEGACY_UPLOAD_CHUNK_BYTES,
  MAX_SUBMISSION_BYTES,
  notFound,
  tooLarge,
  unavailable,
  visibleAssignment,
} from "../lib/api.js";
import { base64Decode } from "../lib/ai/base64.js";
import { submissionDict } from "../lib/presenters.js";
import { getGroup } from "../lib/repo/groups.js";
import { createReview, getReviewForSubmission, updateReviewAiSummary } from "../lib/repo/reviews.js";
import { listQuizzesForSubmission } from "../lib/repo/quizzes.js";
import {
  acceptReservedSubmission,
  cancelSubmissionUpload,
  claimSubmissionUpload,
  clearSubmissionUploadAiFile,
  countSubmissionUploadChunks,
  createSubmissionUpload,
  deleteSubmissionUpload,
  getSubmission,
  getSubmissionByPendingUploadId,
  getSubmissionBySourceUploadId,
  getSubmissionUpload,
  getSubmissionUploadChunk,
  linkSubmissionUpload,
  markSubmissionUploadSendUnknown,
  markSubmissionUploadSending,
  releaseSubmissionUploadCompletion,
  reserveSubmissionForUpload,
  saveSubmissionUploadChunk,
  setSubmissionUploadAiFile,
  setSubmissionUploadAiState,
  setSubmissionUploadAiUpload,
  setSubmissionUploadError,
  setSubmissionUploadReceipt,
  setSubmissionUploadReports,
  setSubmissionUploadStudentConfirmed,
} from "../lib/repo/submissions.js";
import {
  LEVELS,
  MAX_QUESTIONS,
  QUESTION_COUNTS,
  summarizeSubmission,
  summarizeSubmissionFile,
} from "../lib/services/ai_feedback.js";
import { quizScore } from "../lib/services/exam.js";
import {
  buildReportCaption,
  collectSupervisorIds,
  sendSubmissionReport,
  updateSubmissionReportCaption,
} from "../lib/services/submission_report.js";
import {
  buildAiProvider,
  confirmSubmissionToStudent,
  fileMimeType,
  IntakeBlocked,
  intakeSubmission,
  uploadToTelegram,
} from "../lib/services/webapp_intake.js";

const MAX_NOTE_LENGTH = 200;
const MAX_FILENAME_LENGTH = 255;

export default async function submit(input, ctx) {
  const user = await currentUser(ctx);
  const assignmentId = fieldInt(input, "assignment_id");
  const assignment = await visibleAssignment(user.id, assignmentId);
  const group = await getGroup(assignment.group_id);
  if (!group) {
    notFound("group_not_found");
  }

  const action = String(input?.action ?? "file").trim().toLowerCase();
  if (action === "chunk") {
    return await storeChunk(input, user, assignment);
  }
  if (action === "complete") {
    return await completeUpload(input, user, assignment, group);
  }
  if (action === "ai_start") {
    return await startAiUpload(input, user, assignment);
  }
  if (action === "ai_chunk") {
    return await uploadAiChunk(input, user, assignment);
  }
  if (action === "ai_upload") {
    return await uploadAiFile(input, user, assignment);
  }
  if (action === "ai_generate") {
    return await generateAiSummary(input, user, assignment);
  }
  if (action === "ai_finalize") {
    return await finalizeAiSummary(input, user, assignment, group);
  }
  if (action === "diagnostic") {
    return await recordUploadDiagnostic(input, user, assignment);
  }
  if (action === "status") {
    return await uploadStatus(input, user, assignment, group);
  }
  if (action === "ack") {
    return await acknowledgeUpload(input, user, assignment);
  }
  if (action === "cancel") {
    return await cancelUpload(input, user);
  }
  if (action !== "file") {
    badRequest("invalid_upload_action", "unknown upload action");
  }

  // Older clients can send the whole file in one request
  const upload = readUpload(input);
  const note = readNote(input);
  return await processUpload(user, assignment, group, upload, note);
}

async function storeChunk(input, user, assignment) {
  const uploadId = readUploadId(input);
  const chunkIndex = readInteger(input, "chunk_index");
  const totalChunks = readInteger(input, "total_chunks");
  const fileSize = readInteger(input, "file_size");
  const chunkSize = readChunkSize(input);
  const filename = String(input?.filename ?? "").trim().slice(0, MAX_FILENAME_LENGTH) || "submission";
  const mimeType = String(input?.mime_type ?? "").trim() || "application/octet-stream";
  const raw = String(input?.chunk_base64 ?? "").trim();

  if (fileSize <= 0 || fileSize > MAX_SUBMISSION_BYTES) {
    tooLarge("file_too_large", `maximum submission size is ${MAX_SUBMISSION_BYTES} bytes`);
  }
  const expectedChunks = Math.ceil(fileSize / chunkSize);
  if (totalChunks !== expectedChunks || chunkIndex < 0 || chunkIndex >= totalChunks) {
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

  let upload = await getSubmissionUpload(uploadId);
  if (!upload) {
    if (chunkIndex !== 0) {
      notFound("upload_not_found");
    }
    upload = await createSubmissionUpload({
      uploadId,
      userId: user.id,
      assignmentId: assignment.id,
      filename,
      mimeType,
      fileSize,
      totalChunks,
    });
  }

  if (
    Number(upload.user_id) !== Number(user.id) ||
    Number(upload.assignment_id) !== Number(assignment.id)
  ) {
    notFound("upload_not_found");
  }
  if (
    Number(upload.file_size) !== fileSize ||
    Number(upload.total_chunks) !== totalChunks ||
    String(upload.filename) !== filename ||
    String(upload.mime_type) !== mimeType
  ) {
    conflict("upload_metadata_mismatch", "the upload metadata does not match the first chunk");
  }
  if (String(upload.state ?? "uploading") !== "uploading") {
    conflict("upload_not_accepting_chunks", "the upload no longer accepts file chunks");
  }

  const existingChunk = await getSubmissionUploadChunk(uploadId, chunkIndex);
  if (existingChunk && String(existingChunk.data) !== raw) {
    conflict("upload_chunk_mismatch", "the repeated chunk does not match the stored bytes");
  }

  const received = await saveSubmissionUploadChunk(uploadId, chunkIndex, raw);
  const storedChunk = await getSubmissionUploadChunk(uploadId, chunkIndex);
  if (!storedChunk || String(storedChunk.data) !== raw) {
    conflict("upload_chunk_mismatch", "the repeated chunk does not match the stored bytes");
  }
  const current = await getSubmissionUpload(uploadId);
  if (!current || String(current.state ?? "uploading") !== "uploading") {
    conflict("upload_not_accepting_chunks", "the upload no longer accepts file chunks");
  }
  return {
    upload_id: uploadId,
    received_chunks: received,
    total_chunks: totalChunks,
    complete: received === totalChunks,
  };
}

async function completeUpload(input, user, assignment, group) {
  const uploadId = readUploadId(input);
  const upload = await ownedUpload(uploadId, user, assignment);

  if (String(upload.state ?? "uploading") === "canceled") {
    conflict("upload_canceled", "the upload was canceled");
  }
  if (String(upload.state ?? "") === "send_unknown") {
    conflict("send_unknown", "Telegram delivery is uncertain and will not be repeated automatically");
  }

  // Repeated completion uses only the exact upload id to recover the accepted submission
  if (upload.submission_id) {
    const submission = await getSubmission(upload.submission_id);
    if (
      submission &&
      String(submission.source_upload_id ?? "") === uploadId &&
      String(submission.status ?? "") !== "uploading"
    ) {
      await linkSubmissionUpload(uploadId, submission.id, Number(submission.content_version ?? 1));
      await ensureAcceptedArtifacts(uploadId, submission, group, user, { assignment });
      return await formatSubmissionResult(submission, group, uploadId);
    }
  }

  // Saved Telegram receipts are repaired without another Telegram call
  const savedReceipt = readReceipt(upload);
  if (savedReceipt) {
    const aiPending = await isDeferredAiUpload(upload);
    const accepted = await acceptReservedSubmission(
      uploadId,
      Number(upload.submission_id),
      Number(upload.submission_version ?? 1),
      savedReceipt,
      { aiPending },
    );
    if (accepted) {
      await ensureAcceptedArtifacts(uploadId, accepted, group, user, { assignment });
      return await formatSubmissionResult(accepted, group, uploadId);
    }
  }

  const completionToken = `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  const staleBefore = new Date(Date.now() - 120000).toISOString();
  const claim = await claimSubmissionUpload(uploadId, completionToken, staleBefore);
  if (!claim.claimed) {
    const current = claim.upload;
    if (current?.submission_id) {
      const submission = await getSubmission(current.submission_id);
      if (submission && String(submission.source_upload_id ?? "") === uploadId) {
        await ensureAiArtifacts(uploadId, submission);
        return await formatSubmissionResult(submission, group, uploadId);
      }
    }
    if (String(current?.state ?? "") === "canceled") {
      conflict("upload_canceled", "the upload was canceled");
    }
    if (String(current?.state ?? "") === "send_unknown") {
      conflict("send_unknown", "Telegram delivery is uncertain and will not be repeated automatically");
    }
    conflict("upload_in_progress", "another request is completing this upload");
  }

  const claimedUpload = claim.upload ?? upload;
  const fileSize = Number(claimedUpload.file_size);
  let deliveryStarted = false;
  try {
    // Exact reverse provenance repairs responses lost during submission reservation
    let submission = await getSubmissionByPendingUploadId(uploadId);
    if (!submission) submission = await getSubmissionBySourceUploadId(uploadId);
    if (!submission) {
      const reservation = await reserveSubmissionForUpload({
        uploadId,
        assignmentId: assignment.id,
        userId: user.id,
        transcript: readNote(input),
      });
      if (!reservation.reserved) {
        if (reservation.blocked === "upload_in_progress") {
          conflict("upload_in_progress", "another upload is already delivering this homework");
        }
        conflict("already_submitted", `submission is ${reservation.blocked}`);
      }
      submission = reservation.submission;
    }
    if (!submission) {
      unavailable("submission_reservation_failed", "the homework could not be reserved safely");
    }
    const version = Number(submission.content_version ?? 1);
    await linkSubmissionUpload(uploadId, submission.id, version);

    await ensureUploadChunksComplete(claimedUpload);
    // Original bytes go directly to Telegram and temporary chunks are never exposed
    const uploadPayload = {
      content: await assembleUpload(claimedUpload),
      filename: String(claimedUpload.filename),
      contentType: String(claimedUpload.mime_type),
      fileSize,
    };
    const mimeType = fileMimeType(uploadPayload);
    // Large files use resumable AI stages while smaller files keep inline summaries
    const deferAi = Boolean(mimeType) && fileSize > DEFERRED_AI_MIN_BYTES;
    const note = readNote(input);

    let summary = null;
    if (!deferAi && mimeType) {
      const provider = await buildAiProvider();
      summary = await summarizeSubmission(provider, uploadPayload.content, mimeType);
    }

    const recipients = await collectSupervisorIds(group, user.telegram_id);
    const primary = recipients[0] ?? user.telegram_id;
    const caption = await buildReportCaption(
      assignment,
      user,
      { ...submission, transcript: note },
      group.timezone,
      summary?.summary_fa ?? null,
      { group, note, aiPending: deferAi },
    );

    deliveryStarted = await markSubmissionUploadSending(uploadId, submission.id, version);
    if (!deliveryStarted) {
      conflict("upload_in_progress", "the homework delivery is already in progress");
    }
    const uploaded = await uploadToTelegram(primary, uploadPayload, caption);
    const receipt = {
      chat_id: primary,
      message_id: uploaded.messageId,
      file_id: uploaded.fileId,
      file_type: uploaded.fileType,
      file_size: uploaded.fileSize ?? fileSize,
      report_messages: uploaded.messageId
        ? [{ chat_id: primary, message_id: uploaded.messageId }]
        : [],
    };
    await setSubmissionUploadReceipt(uploadId, receipt);
    const accepted = await acceptReservedSubmission(
      uploadId,
      submission.id,
      version,
      receipt,
      { aiPending: deferAi },
    );
    if (!accepted) {
      unavailable("submission_persistence_failed", "the homework was sent but its receipt could not be saved");
    }
    await ensureAcceptedArtifacts(
      uploadId,
      accepted,
      group,
      user,
      {
        assignment,
        recipients,
        primary,
        summary,
        deferAi,
        mimeType,
        note,
      },
    );
    return await formatSubmissionResult(accepted, group, uploadId);
  } catch (error) {
    const current = await getSubmissionUpload(uploadId);
    if (deliveryStarted && !readReceipt(current)) {
      // Telegram has no idempotency key so an uncertain send is never repeated
      await markSubmissionUploadSendUnknown(uploadId, error);
    } else {
      await releaseSubmissionUploadCompletion(uploadId, completionToken);
    }
    throw error;
  }
}

async function ensureAcceptedArtifacts(uploadId, submission, group, user, options = {}) {
  const assignment = options.assignment ?? assignmentFromSubmission(submission);
  const artifacts = await ensureAiArtifacts(uploadId, submission, options);
  const { upload, review, deferred } = artifacts;
  const summary = options.summary ?? review.ai_summary ?? null;

  if (String(upload?.reports_state ?? "pending") !== "complete") {
    const recipients = options.recipients ?? await collectSupervisorIds(group, user.telegram_id);
    const primary = options.primary ?? recipients[0] ?? user.telegram_id;
    const others = recipients.slice(1);
    try {
      const report = await sendSubmissionReport(
        assignment,
        group,
        user,
        submission,
        summary?.summary_fa ?? review.ai_summary ?? null,
        {
          recipients: others,
          aiPending: deferred && !review.ai_summary,
          extraMessages: submission.message_id
            ? [{ chat_id: primary, message_id: submission.message_id }]
            : [],
        },
      );
      if (report.failed === 0) {
        await setSubmissionUploadReports(uploadId, report.messages, "complete");
      }
    } catch (error) {
      console.error("could not send the secondary submission reports", uploadId, error);
    }
  }

  if (!upload?.student_confirmed) {
    await confirmSubmissionToStudent(user.telegram_id, assignment, user.locale);
    await setSubmissionUploadStudentConfirmed(uploadId, true);
  }
}

// Durable review and AI state is idempotent so lost completion responses can repair the same upload
async function ensureAiArtifacts(uploadId, submission, options = {}) {
  const upload = await getSubmissionUpload(uploadId);
  const version = Number(submission.content_version ?? 1);
  const fileSize = Number(submission.file_size ?? upload?.file_size ?? 0);
  const mimeType = options.mimeType ?? await uploadFileMimeType(upload);
  const deferred =
    options.deferAi ??
    (Boolean(mimeType) && fileSize > DEFERRED_AI_MIN_BYTES);

  let review = await getReviewForSubmission(submission.id);
  if (!review) {
    review = await createReview(
      submission.id,
      options.summary?.summary_fa ?? null,
      options.summary ? "pending_confirmation" : deferred ? "pending" : "failed",
      options.summary?.topic ?? null,
      version,
    );
  }

  const currentState = String(upload?.ai_state ?? "not_required");
  const summary = options.summary?.summary_fa ?? review.ai_summary ?? null;
  if (summary) {
    if (!["summary_ready", "finalize_pending", "finalized"].includes(currentState)) {
      await setSubmissionUploadAiState(uploadId, "summary_ready");
    }
  } else if (deferred) {
    if (!["pending", "summary_ready", "finalize_pending", "finalized"].includes(currentState)) {
      await setSubmissionUploadAiState(uploadId, "pending");
    }
  } else if (!["pending", "summary_ready", "finalize_pending", "finalized", "unsupported"].includes(currentState)) {
    await setSubmissionUploadAiState(uploadId, "not_required");
  }

  return {
    upload: await getSubmissionUpload(uploadId),
    review,
    deferred,
    mimeType,
  };
}

function assignmentFromSubmission(submission) {
  // Repair uses a placeholder until the endpoint reloads the real assignment
  return submission.__assignment ?? {
    id: submission.assignment_id,
    title: "",
  };
}

function readReceipt(upload) {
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

async function ensureUploadChunksComplete(upload) {
  const uploadId = String(upload.upload_id);
  const count = await countSubmissionUploadChunks(uploadId);
  const totalChunks = Number(upload.total_chunks);
  if (count !== totalChunks) {
    conflict("upload_incomplete", "not every file chunk has been received");
  }
}

async function uploadFileMimeType(upload) {
  const first = await getSubmissionUploadChunk(String(upload.upload_id), 0);
  if (!first) {
    conflict("upload_incomplete", "the first file chunk is missing");
  }
  const content = base64Decode(String(first.data));
  return fileMimeType({
    content,
    contentType: String(upload.mime_type ?? "application/octet-stream"),
    filename: String(upload.filename ?? "submission"),
  });
}

async function isDeferredAiUpload(upload) {
  const fileSize = Number(upload?.file_size ?? 0);
  if (fileSize <= DEFERRED_AI_MIN_BYTES) {
    return false;
  }
  return Boolean(await uploadFileMimeType(upload));
}

async function assembleUpload(upload) {
  const uploadId = String(upload.upload_id);
  await ensureUploadChunksComplete(upload);
  const totalChunks = Number(upload.total_chunks);
  const fileSize = Number(upload.file_size);
  const total = new Uint8Array(fileSize);
  let offset = 0;

  // Chunks are read individually to avoid the production result size limit
  for (let index = 0; index < totalChunks; index += 1) {
    const chunk = await getSubmissionUploadChunk(uploadId, index);
    if (!chunk) {
      conflict("upload_incomplete", "one file chunk is missing");
    }
    const content = base64Decode(String(chunk.data));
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

async function startAiUpload(input, user, assignment) {
  const uploadId = readUploadId(input);
  const upload = await ownedUpload(uploadId, user, assignment);
  if (!upload.submission_id) {
    conflict("upload_not_accepted", "the homework file has not been accepted yet");
  }
  const submission = await getSubmission(upload.submission_id);
  if (!submission) notFound("submission_not_found");
  assertUploadVersion(upload, submission);
  await ensureAiArtifacts(uploadId, submission);

  const totalChunks = Number(upload.total_chunks ?? 0);
  if (upload.ai_file_uri && upload.ai_file_name) {
    return {
      upload_id: uploadId,
      uploaded: true,
      complete: true,
      reused: true,
      offset: Number(upload.file_size ?? 0),
      next_chunk_index: totalChunks,
      total_chunks: totalChunks,
    };
  }

  const mimeType = await uploadFileMimeType(upload);
  if (!mimeType) {
    await setSubmissionUploadAiState(uploadId, "unsupported");
    unavailable("ai_file_unsupported", "the homework file type cannot be summarized");
  }

  // Gemini nonfinal chunks require 8 MiB multiples so small student files upload as one final chunk
  await ensureUploadChunksComplete(upload);
  const content = await assembleUpload(upload);
  const provider = await buildAiProvider();
  let uploaded;
  try {
    uploaded = await provider.uploadFileForModel(content, mimeType);
  } catch (error) {
    await setSubmissionUploadAiState(uploadId, "pending", error);
    throw error;
  }
  if (!uploaded?.uri || !uploaded?.name) {
    await setSubmissionUploadAiState(uploadId, "failed");
    unavailable("ai_file_upload_failed", "the homework file could not be prepared for the AI summary");
  }

  await setSubmissionUploadAiFile(uploadId, uploaded.uri, uploaded.name, mimeType);
  await setSubmissionUploadAiState(uploadId, "pending");
  return {
    upload_id: uploadId,
    uploaded: true,
    complete: true,
    reused: false,
    offset: Number(upload.file_size ?? content.length),
    next_chunk_index: totalChunks,
    total_chunks: totalChunks,
  };
}

async function uploadAiChunk(input, user, assignment) {
  const uploadId = readUploadId(input);
  const chunkIndex = readInteger(input, "chunk_index");
  const upload = await ownedUpload(uploadId, user, assignment);
  if (!upload.submission_id) {
    conflict("ai_file_not_ready", "the homework file is not ready for upload");
  }
  const submission = await getSubmission(upload.submission_id);
  if (!submission) notFound("submission_not_found");
  assertUploadVersion(upload, submission);

  const totalChunks = Number(upload.total_chunks ?? 0);
  if (chunkIndex < 0 || chunkIndex >= totalChunks) {
    badRequest("invalid_upload_chunk", "the AI upload chunk is invalid");
  }
  if (upload.ai_file_uri && upload.ai_file_name) {
    // Legacy AI chunk calls are acknowledged without resending bytes
    return {
      upload_id: uploadId,
      chunk_index: chunkIndex,
      offset: Number(upload.file_size ?? 0),
      next_chunk_index: totalChunks,
      total_chunks: totalChunks,
      uploaded: true,
      reused: true,
    };
  }
  if (!upload.ai_upload_url) {
    conflict("ai_file_not_ready", "the homework file is not ready for upload");
  }
  const chunk = await getSubmissionUploadChunk(uploadId, chunkIndex);
  if (!chunk) {
    conflict("upload_incomplete", "the AI upload chunk is missing");
  }
  const content = base64Decode(String(chunk.data));
  const offset = Number(upload.ai_upload_offset ?? 0);
  const expectedIndex = await aiNextChunkIndex(upload, offset);
  if (expectedIndex === null) {
    conflict("ai_upload_out_of_sync", "the AI upload offset is not aligned with the file chunks");
  }

  // Durable chunks return the next index without uploading the same bytes again
  if (chunkIndex < expectedIndex) {
    if (chunkIndex + 1 === expectedIndex) {
      return {
        upload_id: uploadId,
        chunk_index: chunkIndex,
        offset,
        next_chunk_index: expectedIndex,
        total_chunks: totalChunks,
        uploaded: Boolean(upload.ai_file_uri && upload.ai_file_name),
        reused: true,
      };
    }
    conflict("ai_upload_out_of_sync", "the AI upload chunks are out of order");
  }
  if (chunkIndex > expectedIndex) {
    conflict("ai_upload_out_of_sync", "the AI upload chunks are out of order");
  }

  const provider = await buildAiProvider();
  const final = chunkIndex === totalChunks - 1;
  let uploaded;
  try {
    uploaded = await provider.uploadFileChunk(
      String(upload.ai_upload_url),
      content,
      offset,
      final,
    );
  } catch (error) {
    // The remote session is queried after a lost response so retries resume at the correct offset
    const reconciled = await reconcileAiUpload(provider, upload, true);
    if (reconciled) {
      const nextIndex = await aiNextChunkIndex(reconciled, Number(reconciled.ai_upload_offset ?? offset));
      if (nextIndex > chunkIndex) {
        return {
          upload_id: uploadId,
          chunk_index: chunkIndex,
          offset: Number(reconciled.ai_upload_offset ?? offset),
          next_chunk_index: nextIndex,
          total_chunks: totalChunks,
          uploaded: Boolean(reconciled.ai_file_uri && reconciled.ai_file_name),
          reused: true,
        };
      }
    }
    throw error;
  }

  const acceptedOffset = Number(uploaded.offset ?? offset + content.length);
  if (acceptedOffset !== offset + content.length) {
    conflict("ai_upload_out_of_sync", "the AI provider accepted an unexpected byte offset");
  }
  if (final && !(uploaded.uri && uploaded.name)) {
    unavailable("ai_file_upload_failed", "the homework file could not be prepared for the AI summary");
  }
  await setSubmissionUploadAiUpload(
    uploadId,
    String(upload.ai_upload_url),
    acceptedOffset,
    uploaded.uri ?? null,
    uploaded.name ?? null,
  );
  if (final && uploaded.uri && uploaded.name) {
    await setSubmissionUploadAiState(uploadId, "pending");
  }
  const current = await getSubmissionUpload(uploadId);
  return {
    upload_id: uploadId,
    chunk_index: chunkIndex,
    offset: acceptedOffset,
    next_chunk_index: await aiNextChunkIndex(current, acceptedOffset),
    total_chunks: totalChunks,
    uploaded: Boolean(final && uploaded.uri && uploaded.name),
    reused: false,
  };
}

// Stored offsets only move forward and never exceed the actual file
async function reconcileAiUpload(provider, upload, quiet = false) {
  const uploadId = String(upload.upload_id);
  const fileSize = Number(upload.file_size ?? 0);
  let offset = Number(upload.ai_upload_offset ?? 0);
  let uri = upload.ai_file_uri ?? null;
  let name = upload.ai_file_name ?? null;
  try {
    const status = await provider.queryFileUpload(String(upload.ai_upload_url));
    if (status?.offset !== null && status?.offset !== undefined) {
      const remoteOffset = Number(status.offset);
      if (
        Number.isSafeInteger(remoteOffset) &&
        remoteOffset >= offset &&
        remoteOffset <= fileSize
      ) {
        offset = remoteOffset;
      }
    }
    if (status?.uri) uri = String(status.uri);
    if (status?.name) name = String(status.name);
  } catch (error) {
    if (!quiet) {
      console.warn("could not query the resumable AI upload", uploadId, error);
    }
  }
  if (
    offset !== Number(upload.ai_upload_offset ?? 0) ||
    uri !== (upload.ai_file_uri ?? null) ||
    name !== (upload.ai_file_name ?? null)
  ) {
    await setSubmissionUploadAiUpload(uploadId, String(upload.ai_upload_url), offset, uri, name);
  }
  return await getSubmissionUpload(uploadId);
}

async function aiChunkSize(upload) {
  const first = await getSubmissionUploadChunk(String(upload.upload_id), 0);
  if (!first) return 0;
  return base64Decode(String(first.data)).length;
}

async function aiNextChunkIndex(upload, offset) {
  const totalChunks = Number(upload.total_chunks ?? 0);
  const fileSize = Number(upload.file_size ?? 0);
  const currentOffset = Number(offset ?? 0);
  if (currentOffset >= fileSize) return totalChunks;
  const chunkSize = await aiChunkSize(upload);
  if (chunkSize <= 0 || currentOffset % chunkSize !== 0) return null;
  return Math.min(totalChunks, Math.floor(currentOffset / chunkSize));
}

async function uploadAiFile(input, user, assignment) {
  const uploadId = readUploadId(input);
  const upload = await ownedUpload(uploadId, user, assignment);
  if (!upload.submission_id) {
    conflict("upload_not_accepted", "the homework file has not been accepted yet");
  }
  const submission = await getSubmission(upload.submission_id);
  if (!submission) notFound("submission_not_found");
  assertUploadVersion(upload, submission);
  if (upload.ai_file_uri && upload.ai_file_name) {
    return { upload_id: uploadId, uploaded: true, reused: true };
  }

  const content = await assembleUpload(upload);
  const payload = {
    content,
    filename: String(upload.filename),
    contentType: String(upload.mime_type),
  };
  const mimeType = fileMimeType(payload);
  if (!mimeType) {
    unavailable("ai_file_unsupported", "the homework file type cannot be summarized");
  }

  const provider = await buildAiProvider();
  let uploaded;
  try {
    uploaded = await provider.uploadFileForModel(content, mimeType);
  } catch (error) {
    console.error("could not upload the homework file to the AI provider", uploadId, error);
    throw error;
  }
  if (!uploaded?.uri || !uploaded?.name) {
    unavailable("ai_file_upload_failed", "the homework file could not be prepared for the AI summary");
  }
  await setSubmissionUploadAiFile(uploadId, uploaded.uri, uploaded.name, mimeType);
  return { upload_id: uploadId, uploaded: true, reused: false };
}

async function generateAiSummary(input, user, assignment) {
  const uploadId = readUploadId(input);
  const upload = await ownedUpload(uploadId, user, assignment);
  if (!upload.ai_file_uri || !upload.ai_file_name || !upload.submission_id) {
    conflict("ai_file_not_ready", "the homework file is not ready for summarization");
  }
  const submission = await getSubmission(upload.submission_id);
  if (!submission) notFound("submission_not_found");
  assertUploadVersion(upload, submission);

  let review = await getReviewForSubmission(upload.submission_id);
  if (!review) {
    await ensureAiArtifacts(uploadId, submission);
    review = await getReviewForSubmission(upload.submission_id);
  }
  if (!review) {
    conflict("review_not_found", "the submission review was not found");
  }
  const sourceVersion = Number(upload.submission_version ?? review.source_version ?? 1);
  if (Number(review.source_version ?? 1) !== sourceVersion) {
    conflict("submission_replaced", "the homework was replaced before its summary was ready");
  }
  if (review.ai_summary) {
    return {
      upload_id: uploadId,
      ai: {
        available: true,
        summary: review.ai_summary,
        topic: review.topic ?? null,
        pending: false,
      },
    };
  }

  const provider = await buildAiProvider();
  const fileReference = {
    uri: String(upload.ai_file_uri),
    name: String(upload.ai_file_name),
    mimeType: String(upload.mime_type),
  };
  try {
    await provider.ensureFileReady(fileReference);
  } catch (error) {
    if (Number(error?.status) === 422) {
      // Rejected temporary files are cleared so the next attempt uploads original bytes again
      await clearSubmissionUploadAiFile(uploadId);
      unavailable("ai_file_reupload_required", "the homework file must be uploaded to the AI again");
    }
    if (Number(error?.status) === 503) {
      unavailable("ai_file_not_ready", "the homework file is still being prepared");
    }
    throw error;
  }

  const summary = await summarizeSubmissionFile(provider, fileReference, fileReference.mimeType);
  if (!summary?.summary_fa) {
    unavailable("ai_summary_failed", "the AI summary could not be prepared");
  }
  const updated = await updateReviewAiSummary(
    review.id,
    summary.summary_fa,
    summary.topic ?? null,
    sourceVersion,
    uploadId,
  );
  if (!updated) {
    conflict("submission_replaced", "the homework was replaced before its summary was saved");
  }
  await setSubmissionUploadAiState(uploadId, "summary_ready");
  return {
    upload_id: uploadId,
    ai: {
      available: true,
      summary: summary.summary_fa,
      topic: summary.topic ?? null,
      pending: false,
    },
  };
}

async function finalizeAiSummary(input, user, assignment, group) {
  const uploadId = readUploadId(input);
  const upload = await getSubmissionUpload(uploadId);
  if (!upload) {
    // Repeated cleanup after success is already complete
    return { upload_id: uploadId, finalized: true };
  }
  if (
    Number(upload.user_id) !== Number(user.id) ||
    Number(upload.assignment_id) !== Number(assignment.id)
  ) {
    notFound("upload_not_found");
  }
  if (!upload.submission_id) {
    conflict("upload_not_accepted", "the homework file has not been accepted yet");
  }

  const submission = await getSubmission(upload.submission_id);
  if (!submission) {
    notFound("submission_not_found");
  }
  // The content version is checked before review access so stale AI jobs stop with a replacement error
  assertUploadVersion(upload, submission);
  const review = await getReviewForSubmission(upload.submission_id);
  if (!review?.ai_summary) {
    unavailable("ai_summary_failed", "the AI summary is not ready yet");
  }
  const sourceVersion = Number(upload.submission_version ?? review.source_version ?? 1);
  if (Number(review.source_version ?? 1) !== sourceVersion) {
    conflict("submission_replaced", "the homework was replaced before its summary was ready");
  }

  const quizzes = await listQuizzesForSubmission(submission.id);
  const score = quizzes.length > 0
    ? quizScore(quizzes)
    : review.status === "quiz_skipped"
      ? { skipped: true }
      : null;

  let captionResult = { updated: 0, total: 0 };
  try {
    captionResult = await updateSubmissionReportCaption(
      assignment,
      group,
      user,
      submission,
      review.ai_summary,
      { score },
    );
  } catch (error) {
    // Caption failures do not discard stored summaries or temporary chunks
    console.error("could not add the AI summary to the teacher caption", uploadId, error);
    unavailable("caption_update_failed", "the teacher caption could not be updated yet");
  }
  if (captionResult.total > 0 && captionResult.updated < captionResult.total) {
    unavailable("caption_update_failed", "the teacher caption could not be updated yet");
  }

  // Temporary chunks and staged model files are removed only after finalization
  await removeUpload(uploadId);
  return {
    upload_id: uploadId,
    finalized: true,
    ai: {
      available: true,
      summary: review.ai_summary,
      topic: review.topic ?? null,
      pending: false,
    },
  };
}

async function recordUploadDiagnostic(input, user, assignment) {
  const uploadId = readUploadId(input);
  let upload = await getSubmissionUpload(uploadId);
  if (!upload) {
    const fileSize = readInteger(input, "file_size");
    const totalChunks = readInteger(input, "total_chunks");
    upload = await createSubmissionUpload({
      uploadId,
      userId: user.id,
      assignmentId: assignment.id,
      filename: String(input?.filename ?? "submission").slice(0, MAX_FILENAME_LENGTH),
      mimeType: String(input?.mime_type ?? "application/octet-stream"),
      fileSize,
      totalChunks,
    });
  }
  if (
    Number(upload.user_id) !== Number(user.id) ||
    Number(upload.assignment_id) !== Number(assignment.id)
  ) {
    notFound("upload_not_found");
  }
  let parameters = {};
  try {
    const parsed = JSON.parse(String(input?.error_parameters ?? "{}"));
    if (parsed && typeof parsed === "object") parameters = parsed;
  } catch {
  }
  const detail = {
    type: String(input?.error_type ?? "unknown").slice(0, 80),
    code: String(input?.error_code ?? "unknown").slice(0, 80),
    status: Number(input?.error_status ?? 0) || 0,
    message: String(input?.error_message ?? "").slice(0, 600),
    parameters,
    chunk_index: Number(input?.chunk_index ?? -1),
    recorded_at: new Date().toISOString(),
  };
  if (!upload.submission_id && String(upload.state ?? "uploading") === "uploading") {
    await cancelSubmissionUpload(uploadId);
  }
  await setSubmissionUploadError(uploadId, JSON.stringify(detail));
  return { upload_id: uploadId, recorded: true };
}

async function uploadStatus(input, user, assignment, group) {
  const uploadId = readUploadId(input);
  const upload = await ownedUpload(uploadId, user, assignment);
  const payload = {
    upload_id: uploadId,
    received_chunks: Number(upload.received_chunks ?? 0),
    total_chunks: Number(upload.total_chunks ?? 0),
    submission_id: upload.submission_id ?? null,
    ai_file_uploaded: Boolean(upload.ai_file_uri && upload.ai_file_name),
    ai_state: upload.ai_state ?? null,
    state: upload.state ?? "uploading",
    delivery_state: upload.delivery_state ?? null,
    submission_version: upload.submission_version ?? null,
    last_error: upload.last_error ?? null,
  };
  if (upload.submission_id) {
    const submission = await getSubmission(upload.submission_id);
    const accepted =
      submission &&
      String(upload.state ?? "") === "accepted" &&
      String(submission.delivery_state ?? "") === "accepted" &&
      String(submission.status ?? "") !== "uploading";
    // Reserved submissions are not reported as accepted before durable completion
    if (accepted) {
      const artifacts = await ensureAiArtifacts(uploadId, submission);
      payload.ai_state = artifacts.upload?.ai_state ?? payload.ai_state;
      payload.ai_file_uploaded = Boolean(
        artifacts.upload?.ai_file_uri && artifacts.upload?.ai_file_name,
      );
      payload.result = await formatSubmissionResult(submission, group, uploadId);
    }
  }
  return payload;
}

function assertUploadVersion(upload, submission) {
  const expected = Number(upload?.submission_version ?? submission?.content_version ?? 1);
  const current = Number(submission?.content_version ?? 1);
  if (expected !== current) {
    conflict("submission_replaced", "the homework was replaced before its summary was ready");
  }
}

async function ownedUpload(uploadId, user, assignment) {
  const upload = await getSubmissionUpload(uploadId);
  if (
    !upload ||
    Number(upload.user_id) !== Number(user.id) ||
    Number(upload.assignment_id) !== Number(assignment.id)
  ) {
    notFound("upload_not_found");
  }
  return upload;
}

async function removeUpload(uploadId) {
  try {
    await deleteSubmissionUpload(uploadId);
  } catch (error) {
    // Retention removes leftover temporary uploads if cleanup fails
    console.error("could not remove the temporary submission upload", uploadId, error);
  }
}

async function acknowledgeUpload(input, user, assignment) {
  const uploadId = readUploadId(input);
  const upload = await ownedUpload(uploadId, user, assignment);
  if (!upload.submission_id) {
    conflict("upload_not_accepted", "the homework file has not been accepted yet");
  }
  if (await isDeferredAiUpload(upload)) {
    const review = await getReviewForSubmission(upload.submission_id);
    if (!review?.ai_summary) {
      conflict("ai_summary_pending", "the AI summary is not ready yet");
    }
  }
  await removeUpload(uploadId);
  return { upload_id: uploadId, acknowledged: true, retained: false };
}

async function cancelUpload(input, user) {
  const uploadId = readUploadId(input);
  const upload = await getSubmissionUpload(uploadId);
  if (!upload) return { cancelled: true };
  if (Number(upload.user_id) !== Number(user.id)) {
    notFound("upload_not_found");
  }
  // Accepted homework keeps its temporary state until optional AI work finishes
  if (upload.submission_id) {
    return { cancelled: false, accepted: true };
  }
  // Canceled tombstones prevent late chunks from recreating an upload
  await cancelSubmissionUpload(uploadId);
  return { cancelled: true };
}

async function processUpload(user, assignment, group, upload, note, options = {}) {
  let result;
  try {
    result = await intakeSubmission(user, assignment, group, upload, { note, ...options });
  } catch (error) {
    if (error instanceof IntakeBlocked) {
      if (error.status === "expired") {
        badRequest("assignment_expired", "the assignment deadline has passed");
      }
      conflict("already_submitted", `submission is ${error.status}`);
    }
    throw error;
  }

  return await formatSubmissionResult(result.submission, group, null, result);
}

async function formatSubmissionResult(submission, group, uploadId = null, intake = null) {
  const review = await getReviewForSubmission(submission.id);
  const upload = uploadId ? await getSubmissionUpload(uploadId) : null;
  const summary = review?.ai_summary ?? intake?.aiSummary ?? null;
  const topic = review?.topic ?? intake?.topic ?? null;
  let deferredFallback = false;
  if (
    !summary &&
    upload &&
    Number(upload.file_size ?? 0) > DEFERRED_AI_MIN_BYTES
  ) {
    try {
      deferredFallback = Boolean(await uploadFileMimeType(upload));
    } catch {
      // Durable AI state keeps interrupted jobs pending
    }
  }
  const pending = Boolean(
    !summary &&
      (intake?.aiPending ||
        deferredFallback ||
        review?.status === "pending" ||
        ["pending", "summary_ready", "finalize_pending"].includes(String(upload?.ai_state ?? ""))),
  );
  const payload = {
    submission: submissionDict(submission, group.timezone),
    ai: {
      available: Boolean(summary),
      summary,
      topic,
      pending,
    },
    exam: {
      question_counts: [...QUESTION_COUNTS],
      max_questions: MAX_QUESTIONS,
      levels: [...LEVELS],
    },
  };
  if (uploadId) payload.upload_id = uploadId;
  return payload;
}

// Older clients can use the original single request upload path
function readUpload(input) {
  const raw = input?.file_base64;
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    badRequest("missing_file", "a 'file' part is required");
  }
  const content = base64Decode(String(raw));
  if (content.length === 0) {
    badRequest("empty_file", "the uploaded file is empty");
  }
  if (content.length > MAX_SUBMISSION_BYTES) {
    tooLarge("file_too_large", `maximum upload size is ${MAX_SUBMISSION_BYTES} bytes`);
  }
  const filename = String(input?.filename ?? "").trim().slice(0, MAX_FILENAME_LENGTH) || "submission";
  const contentType = String(input?.mime_type ?? "").trim() || "application/octet-stream";
  return { content, filename, contentType };
}

function readNote(input) {
  return String(input?.note ?? "").trim().slice(0, MAX_NOTE_LENGTH);
}

function readUploadId(input) {
  const uploadId = String(input?.upload_id ?? "").trim();
  if (!/^[A-Za-z0-9_-]{8,96}$/.test(uploadId)) {
    badRequest("invalid_upload_id", "the upload id is invalid");
  }
  return uploadId;
}

function readChunkSize(input) {
  // Legacy cached clients can finish uploads without sending chunk size metadata
  if (input?.chunk_size === undefined || input?.chunk_size === null || input?.chunk_size === "") {
    return LEGACY_UPLOAD_CHUNK_BYTES;
  }
  const value = Number(input.chunk_size);
  if (!Number.isSafeInteger(value) || !ALLOWED_UPLOAD_CHUNK_BYTES.has(value)) {
    badRequest("invalid_upload_chunk", "the upload chunk size is invalid");
  }
  return value;
}

function readInteger(input, name) {
  const value = Number(input?.[name]);
  if (!Number.isSafeInteger(value) || value < 0) {
    badRequest("invalid_upload_chunk", `${name} must be a non-negative integer`);
  }
  return value;
}
