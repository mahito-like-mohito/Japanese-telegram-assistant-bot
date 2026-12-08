
import { and, deleteRows, eq, execute, inArray, insertRow, selectAll, selectOne, sql, updateRow } from "../db.js";
import { isoUtc } from "../time.js";
import { field, inWhere, toIso } from "../_shared.js";

const APPROVED = "approved";
const SUBMITTED_ANY = ["pending", "in_review", "approved", "revision", "failed"];
const PENDING = "pending";

export async function createSubmission(data) {
  const now = isoUtc();
  const id = await insertRow("submissions", {
    assignment_id: field(data, "assignmentId", "assignment_id"),
    user_id: field(data, "userId", "user_id"),
    message_id: field(data, "messageId", "message_id") ?? null,
    file_id: field(data, "fileId", "file_id") ?? null,
    file_type: field(data, "fileType", "file_type") ?? null,
    file_size: field(data, "fileSize", "file_size") ?? null,
    transcript: field(data, "transcript", "transcript") ?? null,
    submitted_at: toIso(field(data, "submittedAt", "submitted_at")),
    status: field(data, "status", "status") ?? PENDING,
    source_upload_id: field(data, "sourceUploadId", "source_upload_id") ?? null,
    pending_upload_id: field(data, "pendingUploadId", "pending_upload_id") ?? null,
    delivery_state: field(data, "deliveryState", "delivery_state") ?? "accepted",
    teacher_chat_id: field(data, "teacherChatId", "teacher_chat_id") ?? null,
    content_version: field(data, "contentVersion", "content_version") ?? 1,
    created_at: now,
    updated_at: now,
  });
  return await getSubmission(id);
}

export async function getSubmission(submissionId) {
  return await selectOne(sql`SELECT * FROM submissions WHERE ${eq("id", submissionId)} LIMIT 1`);
}

export async function getSubmissionFor(assignmentId, userId) {
  return await selectOne(
    sql`SELECT * FROM submissions WHERE ${and(eq("assignment_id", assignmentId), eq("user_id", userId))} LIMIT 1`,
  );
}

export async function getSubmissionBySourceUploadId(uploadId) {
  return await selectOne(
    sql`SELECT * FROM submissions WHERE ${eq("source_upload_id", uploadId)} LIMIT 1`,
  );
}

export async function getSubmissionByPendingUploadId(uploadId) {
  return await selectOne(
    sql`SELECT * FROM submissions WHERE ${eq("pending_upload_id", uploadId)} LIMIT 1`,
  );
}

// The pending upload is the compare and swap key that reserves one submission slot
export async function reserveSubmissionForUpload(data) {
  const now = isoUtc();
  const submittedAt = toIso(data.submittedAt) ?? now;
  const insert = await execute(
    `INSERT INTO submissions (
       assignment_id, user_id, message_id, file_id, file_type, file_size,
       transcript, submitted_at, status, source_upload_id, pending_upload_id,
       delivery_state, teacher_chat_id, content_version, report_messages,
       report_messages_version, created_at, updated_at
     ) VALUES (
       :assignment_id, :user_id, NULL, NULL, NULL, NULL,
       :transcript, :submitted_at, 'uploading', NULL, :upload_id,
       'reserved', NULL, 1, NULL, NULL, :created_at, :updated_at
     )
     ON CONFLICT(assignment_id, user_id) DO NOTHING`,
    {
      ":assignment_id": data.assignmentId,
      ":user_id": data.userId,
      ":transcript": data.transcript ?? null,
      ":submitted_at": submittedAt,
      ":upload_id": data.uploadId,
      ":created_at": now,
      ":updated_at": now,
    },
  );
  if (Number(insert?.rowsAffected ?? 0) > 0) {
    const submission = await getSubmissionByPendingUploadId(data.uploadId);
    return { submission, reserved: true, blocked: null };
  }

  let existing = await getSubmissionFor(data.assignmentId, data.userId);
  if (existing?.pending_upload_id === data.uploadId) {
    return { submission: existing, reserved: true, blocked: null };
  }
  if (existing?.pending_upload_id) {
    return { submission: existing, reserved: false, blocked: "upload_in_progress" };
  }
  if (existing && ["pending", "in_review", "approved"].includes(String(existing.status))) {
    return { submission: existing, reserved: false, blocked: existing.status };
  }

  // The content version changes before old quiz data is removed so late answers cannot attach to replacements
  const replacement = await execute(
    `UPDATE submissions
     SET pending_upload_id = :upload_id,
         delivery_state = 'reserved',
         message_id = NULL,
         file_id = NULL,
         file_type = NULL,
         file_size = NULL,
         transcript = :transcript,
         submitted_at = :submitted_at,
         status = 'uploading',
         teacher_chat_id = NULL,
         report_messages = NULL,
         report_messages_version = NULL,
         content_version = content_version + 1,
         updated_at = :updated_at
     WHERE id = :id
       AND status IN ('revision', 'failed')
       AND pending_upload_id IS NULL`,
    {
      ":upload_id": data.uploadId,
      ":transcript": data.transcript ?? null,
      ":submitted_at": submittedAt,
      ":updated_at": now,
      ":id": existing?.id ?? 0,
    },
  );
  if (Number(replacement?.rowsAffected ?? 0) > 0) {
    if (existing?.id) await deleteSubmissionChildren([existing.id]);
    const submission = await getSubmissionByPendingUploadId(data.uploadId);
    return { submission, reserved: true, blocked: null };
  }

  existing = await getSubmissionFor(data.assignmentId, data.userId);
  if (existing?.pending_upload_id === data.uploadId) {
    return { submission: existing, reserved: true, blocked: null };
  }
  if (existing?.pending_upload_id) {
    return { submission: existing, reserved: false, blocked: "upload_in_progress" };
  }
  return {
    submission: existing,
    reserved: false,
    blocked: existing?.status ?? "already_submitted",
  };
}

// Linking the upload before delivery lets failures recover through exact provenance
export async function linkSubmissionUpload(uploadId, submissionId, version) {
  const result = await execute(
    `UPDATE submission_uploads
     SET submission_id = :submission_id,
         submission_version = :submission_version,
         delivery_state = 'reserved',
         updated_at = :updated_at
     WHERE upload_id = :upload_id
       AND kind = 'submission'
       AND (submission_id IS NULL OR submission_id = :submission_id)`,
    {
      ":submission_id": submissionId,
      ":submission_version": version,
      ":updated_at": isoUtc(),
      ":upload_id": uploadId,
    },
  );
  return Number(result?.rowsAffected ?? 0) > 0;
}

export async function updateSubmissionStatus(submissionId, status) {
  const submission = await getSubmission(submissionId);
  if (!submission) return null;
  await updateRow("submissions", { status, updated_at: isoUtc() }, "id = :id", { ":id": submissionId });
  return null;
}

export async function replaceSubmissionContent(
  submission,
  messageId = null,
  fileId = null,
  fileType = null,
  fileSize = null,
  submittedAt = null,
  transcript = null,
) {
  const submissionId = submission && typeof submission === "object" ? submission.id : submission;
  await execute(
    `UPDATE submissions
     SET message_id = :message_id,
         file_id = :file_id,
         file_type = :file_type,
         file_size = :file_size,
         transcript = :transcript,
         submitted_at = :submitted_at,
         status = :status,
         source_upload_id = NULL,
         pending_upload_id = NULL,
         delivery_state = 'accepted',
         teacher_chat_id = NULL,
         report_messages = NULL,
         report_messages_version = NULL,
         content_version = content_version + 1,
         updated_at = :updated_at
     WHERE id = :id`,
    {
      ":message_id": messageId,
      ":file_id": fileId,
      ":file_type": fileType,
      ":file_size": fileSize,
      ":transcript": transcript ?? null,
      ":submitted_at": toIso(submittedAt),
      ":status": PENDING,
      ":updated_at": isoUtc(),
      ":id": submissionId,
    },
  );
  // Old children are removed only after the version guard excludes stale model responses
  await deleteSubmissionChildren([submissionId]);
  return await getSubmission(submissionId);
}

export async function getSubmittedUserIds(assignmentId) {
  const rows = await selectAll(
    sql`SELECT user_id FROM submissions WHERE ${and(eq("assignment_id", assignmentId), inArray("status", SUBMITTED_ANY))}`,
  );
  return new Set(rows.map((row) => row.user_id));
}

// Report message ids support later caption updates without extra teacher messages
export async function setReportMessages(submissionId, messages, expectedVersion = null) {
  const body = JSON.stringify(Array.isArray(messages) ? messages : []);
  const versionClause = expectedVersion === null || expectedVersion === undefined
    ? ""
    : " AND content_version = :expected_version";
  const params = { ":id": submissionId };
  if (expectedVersion !== null && expectedVersion !== undefined) {
    params[":expected_version"] = expectedVersion;
  }
  const result = await execute(
    `UPDATE submissions
     SET report_messages = :report_messages,
         report_messages_version = :report_messages_version,
         updated_at = :updated_at
     WHERE id = :id${versionClause}`,
    {
      ...params,
      ":report_messages": body,
      ":report_messages_version": expectedVersion ?? null,
      ":updated_at": isoUtc(),
    },
  );
  if (Number(result?.rowsAffected ?? 0) === 0) return null;
  return messages ?? [];
}

export async function getReportMessages(submissionId) {
  const row = await selectOne(sql`
    SELECT report_messages, content_version, report_messages_version
    FROM submissions
    WHERE ${eq("id", submissionId)}
    LIMIT 1
  `);
  // Report ids are valid only for the content version that created them
  if (
    row &&
    row.report_messages_version !== null &&
    row.report_messages_version !== undefined &&
    Number(row.report_messages_version) !== Number(row.content_version)
  ) {
    return [];
  }
  return parseReportMessages(row?.report_messages);
}

function parseReportMessages(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function listPendingSubmissionsPastDue(now, limit = 20) {
  return await selectAll(sql`
    SELECT s.* FROM submissions s
    JOIN assignments a ON a.id = s.assignment_id
    WHERE ${and(sql`s.status = ${PENDING}`, sql`a.due_at < ${now}`)}
    ORDER BY a.due_at
    LIMIT ${limit}
  `);
}

export async function getSubmissionStatusesOfUser(userId) {
  const rows = await selectAll(sql`SELECT status FROM submissions WHERE ${eq("user_id", userId)}`);
  return rows.map((row) => row.status);
}

export async function getStatusesForUser(userId, assignmentIds) {
  if (!assignmentIds || assignmentIds.length === 0) return {};
  const rows = await selectAll(
    sql`SELECT assignment_id, status FROM submissions WHERE ${and(eq("user_id", userId), inArray("assignment_id", assignmentIds))}`,
  );
  const statuses = {};
  for (const row of rows) statuses[row.assignment_id] = row.status;
  return statuses;
}

export async function getApprovedAssignmentIds(userId) {
  const rows = await selectAll(
    sql`SELECT assignment_id FROM submissions WHERE ${and(eq("user_id", userId), eq("status", APPROVED))}`,
  );
  return new Set(rows.map((row) => row.assignment_id));
}

export async function getApprovedUserIds(assignmentId) {
  const rows = await selectAll(
    sql`SELECT user_id FROM submissions WHERE ${and(eq("assignment_id", assignmentId), eq("status", APPROVED))}`,
  );
  return new Set(rows.map((row) => row.user_id));
}

export async function deleteSubmissionsForUser(userId, assignmentIds) {
  if (!assignmentIds || assignmentIds.length === 0) return 0;
  const rows = await selectAll(
    sql`SELECT id FROM submissions WHERE ${and(eq("user_id", userId), inArray("assignment_id", assignmentIds))}`,
  );
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) return 0;
  await deleteSubmissionRows(ids);
  return ids.length;
}

export async function deleteSubmissionChildren(submissionIds) {
  if (!submissionIds || submissionIds.length === 0) return 0;
  const quizzes = inWhere("submission_id", submissionIds);
  await deleteRows("quizzes", quizzes.text, quizzes.params);
  const reviews = inWhere("submission_id", submissionIds);
  await deleteRows("reviews", reviews.text, reviews.params);
  return submissionIds.length;
}

export async function deleteSubmissionRows(submissionIds) {
  if (!submissionIds || submissionIds.length === 0) return 0;
  await deleteSubmissionChildren(submissionIds);
  const rows = inWhere("id", submissionIds);
  return await deleteRows("submissions", rows.text, rows.params);
}

// Upload ownership is checked against both student and assignment before use
export async function createSubmissionUpload(data) {
  const now = isoUtc();
  try {
    await insertRow("submission_uploads", {
      upload_id: data.uploadId,
      user_id: data.userId,
      assignment_id: data.assignmentId,
      kind: data.kind ?? "submission",
      payload_json: data.payloadJson ?? null,
      filename: data.filename,
      mime_type: data.mimeType,
      file_size: data.fileSize,
      total_chunks: data.totalChunks,
      received_chunks: 0,
      state: "uploading",
      created_at: now,
      updated_at: now,
    });
  } catch (error) {
    const message = String(error?.message ?? "");
    if (!message.includes("UNIQUE constraint failed")) throw error;
  }
  return await getSubmissionUpload(data.uploadId);
}

export async function getSubmissionUpload(uploadId) {
  return await selectOne(
    sql`SELECT * FROM submission_uploads WHERE ${eq("upload_id", uploadId)} LIMIT 1`,
  );
}

export async function saveSubmissionUploadChunk(uploadId, chunkIndex, data) {
  // Late chunks cannot revive canceled or accepted uploads
  await execute(
    `INSERT INTO submission_upload_chunks (upload_id, chunk_index, data, created_at)
     SELECT :upload_id, :chunk_index, :data, :created_at
     WHERE EXISTS (
       SELECT 1 FROM submission_uploads
       WHERE upload_id = :upload_id AND state = 'uploading'
     )
     ON CONFLICT(upload_id, chunk_index)
     DO UPDATE SET data = excluded.data
     WHERE submission_upload_chunks.data = excluded.data`,
    {
      ":upload_id": uploadId,
      ":chunk_index": chunkIndex,
      ":data": data,
      ":created_at": isoUtc(),
    },
  );
  const count = await countSubmissionUploadChunks(uploadId);
  await execute(
    `UPDATE submission_uploads
     SET received_chunks = :received_chunks,
         last_error = NULL,
         updated_at = :updated_at
     WHERE upload_id = :upload_id AND state = 'uploading'`,
    {
      ":received_chunks": count,
      ":updated_at": isoUtc(),
      ":upload_id": uploadId,
    },
  );
  return count;
}

export async function getSubmissionUploadChunk(uploadId, chunkIndex) {
  return await selectOne(sql`
    SELECT chunk_index, data, created_at
    FROM submission_upload_chunks
    WHERE ${and(eq("upload_id", uploadId), eq("chunk_index", chunkIndex))}
    LIMIT 1
  `);
}

export async function claimSubmissionUpload(uploadId, token, staleBefore = null) {
  const now = isoUtc();
  const result = await execute(
    `UPDATE submission_uploads
     SET state = 'completing',
         completion_token = :token,
         updated_at = :updated_at
     WHERE upload_id = :upload_id
       AND (
         state = 'uploading'
         OR (state = 'completing' AND updated_at < :stale_before)
       )`,
    {
      ":token": token,
      ":updated_at": now,
      ":upload_id": uploadId,
      ":stale_before": staleBefore ?? now,
    },
  );
  const upload = await getSubmissionUpload(uploadId);
  return {
    claimed: Number(result?.rowsAffected ?? 0) > 0 && upload?.completion_token === token,
    upload,
  };
}

export async function releaseSubmissionUploadCompletion(uploadId, token) {
  await execute(
    `UPDATE submission_uploads
     SET state = 'uploading',
         completion_token = NULL,
         updated_at = :updated_at
     WHERE upload_id = :upload_id
       AND state = 'completing'
       AND completion_token = :token`,
    {
      ":upload_id": uploadId,
      ":token": token,
      ":updated_at": isoUtc(),
    },
  );
}

export async function cancelSubmissionUpload(uploadId) {
  await execute(
    `UPDATE submission_uploads
     SET state = 'canceled',
         completion_token = NULL,
         updated_at = :updated_at
     WHERE upload_id = :upload_id
       AND state = 'uploading'`,
    {
      ":upload_id": uploadId,
      ":updated_at": isoUtc(),
    },
  );
}

export async function markSubmissionUploadSending(uploadId, submissionId, version) {
  const now = isoUtc();
  const result = await execute(
    `UPDATE submission_uploads
     SET state = 'sending',
         delivery_state = 'sending',
         submission_id = :submission_id,
         submission_version = :submission_version,
         completion_token = NULL,
         updated_at = :updated_at
     WHERE upload_id = :upload_id
       AND kind = 'submission'
       AND (submission_id IS NULL OR submission_id = :submission_id)`,
    {
      ":submission_id": submissionId,
      ":submission_version": version,
      ":updated_at": now,
      ":upload_id": uploadId,
    },
  );
  if (Number(result?.rowsAffected ?? 0) === 0) return false;
  await execute(
    `UPDATE submissions
     SET delivery_state = 'sending', updated_at = :updated_at
     WHERE id = :submission_id
       AND pending_upload_id = :upload_id
       AND content_version = :submission_version`,
    {
      ":submission_id": submissionId,
      ":upload_id": uploadId,
      ":submission_version": version,
      ":updated_at": now,
    },
  );
  return true;
}

// Telegram receipts are stored before submission changes so retries never repeat delivery
export async function setSubmissionUploadReceipt(uploadId, receipt) {
  const body = JSON.stringify(receipt ?? {});
  const result = await execute(
    `UPDATE submission_uploads
     SET telegram_receipt = :telegram_receipt,
         state = 'receipt_received',
         delivery_state = 'receipt_received',
         updated_at = :updated_at
     WHERE upload_id = :upload_id
       AND kind = 'submission'`,
    {
      ":telegram_receipt": body,
      ":updated_at": isoUtc(),
      ":upload_id": uploadId,
    },
  );
  return Number(result?.rowsAffected ?? 0) > 0;
}

export async function acceptReservedSubmission(
  uploadId,
  submissionId,
  version,
  receipt,
  options = {},
) {
  const now = isoUtc();
  const reportMessages = JSON.stringify(receipt?.report_messages ?? []);
  const aiPending = options?.aiPending ? 1 : 0;
  const result = await execute(
    `UPDATE submissions
     SET source_upload_id = pending_upload_id,
         pending_upload_id = NULL,
         message_id = :message_id,
         file_id = :file_id,
         file_type = :file_type,
         file_size = :file_size,
         status = 'pending',
         delivery_state = 'accepted',
         teacher_chat_id = :teacher_chat_id,
         report_messages = :report_messages,
         report_messages_version = :submission_version,
         updated_at = :updated_at
     WHERE id = :submission_id
       AND pending_upload_id = :upload_id
       AND content_version = :submission_version`,
    {
      ":message_id": receipt?.message_id ?? null,
      ":file_id": receipt?.file_id ?? null,
      ":file_type": receipt?.file_type ?? null,
      ":file_size": receipt?.file_size ?? null,
      ":teacher_chat_id": receipt?.chat_id ?? null,
      ":report_messages": reportMessages,
      ":submission_version": version,
      ":updated_at": now,
      ":submission_id": submissionId,
      ":upload_id": uploadId,
    },
  );
  if (Number(result?.rowsAffected ?? 0) === 0) {
    const current = await getSubmission(submissionId);
    if (current?.source_upload_id !== uploadId) return null;
  }
  await execute(
    `UPDATE submission_uploads
     SET state = 'accepted',
         delivery_state = 'accepted',
         submission_id = :submission_id,
         submission_version = :submission_version,
         report_messages = :report_messages,
         ai_state = CASE
           WHEN :ai_pending = 1
            AND ai_state NOT IN ('summary_ready', 'finalize_pending', 'finalized', 'unsupported')
             THEN 'pending'
           ELSE ai_state
         END,
         completion_token = NULL,
         updated_at = :updated_at
     WHERE upload_id = :upload_id AND kind = 'submission'`,
    {
      ":submission_id": submissionId,
      ":submission_version": version,
      ":report_messages": reportMessages,
      ":ai_pending": aiPending,
      ":updated_at": now,
      ":upload_id": uploadId,
    },
  );
  return await getSubmission(submissionId);
}

export async function markSubmissionUploadSendUnknown(uploadId, error = null) {
  const now = isoUtc();
  await execute(
    `UPDATE submission_uploads
     SET state = 'send_unknown',
         delivery_state = 'send_unknown',
         completion_token = NULL,
         last_error = :last_error,
         updated_at = :updated_at
     WHERE upload_id = :upload_id AND kind = 'submission'`,
    {
      ":last_error": String(error ?? "").slice(0, 1000),
      ":updated_at": now,
      ":upload_id": uploadId,
    },
  );
}

export async function setSubmissionUploadReports(uploadId, messages, state = "complete") {
  await updateRow(
    "submission_uploads",
    {
      report_messages: JSON.stringify(Array.isArray(messages) ? messages : []),
      reports_state: state,
      updated_at: isoUtc(),
    },
    "upload_id = :upload_id",
    { ":upload_id": uploadId },
  );
}

export async function setSubmissionUploadStudentConfirmed(uploadId, confirmed = true) {
  await updateRow(
    "submission_uploads",
    { student_confirmed: confirmed ? 1 : 0, updated_at: isoUtc() },
    "upload_id = :upload_id",
    { ":upload_id": uploadId },
  );
}

export async function setSubmissionUploadAiState(uploadId, aiState, error = null) {
  // Concurrent AI stages cannot move finalized work backward or hide a ready summary
  const now = isoUtc();
  await execute(
    `UPDATE submission_uploads
     SET ai_state = CASE
           WHEN ai_state = 'finalized' THEN 'finalized'
           WHEN ai_state IN ('summary_ready', 'finalize_pending')
             AND :ai_state IN ('pending', 'failed', 'not_required', 'unsupported')
             THEN ai_state
           WHEN ai_state = 'unsupported'
             AND :ai_state IN ('pending', 'summary_ready', 'finalize_pending', 'finalized')
             THEN :ai_state
           WHEN :ai_state = 'not_required'
             AND ai_state IN ('pending', 'summary_ready', 'finalize_pending', 'finalized', 'failed')
             THEN ai_state
           ELSE :ai_state
         END,
         last_error = CASE
           WHEN :last_error IS NULL THEN last_error
           ELSE :last_error
         END,
         updated_at = :updated_at
     WHERE upload_id = :upload_id`,
    {
      ":ai_state": aiState,
      ":last_error": error === null || error === undefined
        ? null
        : String(error).slice(0, 1000),
      ":updated_at": now,
      ":upload_id": uploadId,
    },
  );
}

export async function setSubmissionUploadAiUpload(
  uploadId,
  uploadUrl = null,
  offset = 0,
  uri = null,
  name = null,
) {
  const data = {
    ai_upload_url: uploadUrl,
    ai_upload_offset: offset,
    updated_at: isoUtc(),
  };
  if (uri) data.ai_file_uri = uri;
  if (name) data.ai_file_name = name;
  await updateRow("submission_uploads", data, "upload_id = :upload_id", { ":upload_id": uploadId });
}

export async function setSubmissionUploadAiFile(uploadId, uri, name, mimeType = null) {
  const data = {
    ai_file_uri: uri,
    ai_file_name: name,
    ai_upload_url: null,
    ai_upload_offset: 0,
    last_error: null,
    updated_at: isoUtc(),
  };
  if (mimeType) data.mime_type = mimeType;
  await updateRow(
    "submission_uploads",
    data,
    "upload_id = :upload_id",
    { ":upload_id": uploadId },
  );
}

export async function clearSubmissionUploadAiFile(uploadId) {
  await updateRow(
    "submission_uploads",
    {
      ai_file_uri: null,
      ai_file_name: null,
      ai_upload_url: null,
      ai_upload_offset: 0,
      updated_at: isoUtc(),
    },
    "upload_id = :upload_id",
    { ":upload_id": uploadId },
  );
}

export async function setSubmissionUploadError(uploadId, message) {
  await updateRow(
    "submission_uploads",
    { last_error: String(message ?? "").slice(0, 1000), updated_at: isoUtc() },
    "upload_id = :upload_id",
    { ":upload_id": uploadId },
  );
}

export async function listPendingSubmissionUploads(userId, staleBefore = null) {
  return await selectAll(sql`
    SELECT upload_id, assignment_id, submission_id, submission_version, file_size, updated_at
    FROM submission_uploads
    WHERE ${and(
      eq("user_id", userId),
      eq("state", "accepted"),
      sql`submission_id IS NOT NULL`,
      sql`ai_state IN ('pending', 'summary_ready', 'finalize_pending', 'failed')`,
      sql`updated_at < ${staleBefore ?? "9999-12-31T23:59:59.999Z"}`,
    )}
    ORDER BY updated_at
  `);
}

export async function countSubmissionUploadChunks(uploadId) {
  const row = await selectOne(sql`
    SELECT COUNT(*) AS count FROM submission_upload_chunks
    WHERE ${eq("upload_id", uploadId)}
  `);
  return Number(row?.count ?? 0);
}

export async function deleteSubmissionUpload(uploadId) {
  await deleteRows("submission_upload_chunks", "upload_id = :upload_id", { ":upload_id": uploadId });
  return await deleteRows("submission_uploads", "upload_id = :upload_id", { ":upload_id": uploadId });
}

export async function deleteSubmissionUploadsForUser(userId) {
  const rows = await selectAll(sql`
    SELECT upload_id FROM submission_uploads WHERE ${eq("user_id", userId)}
  `);
  for (const row of rows) {
    await deleteSubmissionUpload(row.upload_id);
  }
  return rows.length;
}
