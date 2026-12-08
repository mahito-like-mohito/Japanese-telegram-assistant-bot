
import {
  and,
  deleteRows,
  eq,
  execute,
  inArray,
  insertRow,
  selectAll,
  selectOne,
  sql,
  updateRow,
} from "../db.js";
import { isoUtc } from "../time.js";
import { deleteSubmissionRows } from "./submissions.js";
import { field, inWhere, toBool, toIso } from "../_shared.js";

export function normalizeAssignment(row) {
  if (!row) return null;
  return { ...row, is_recurring: toBool(row.is_recurring) };
}

export async function createAssignment(data) {
  const now = isoUtc();
  const sourceUploadId = field(data, "sourceUploadId", "source_upload_id") ?? null;
  let id;
  try {
    id = await insertRow("assignments", {
      group_id: field(data, "groupId", "group_id"),
      title: field(data, "title", "title"),
      description: field(data, "description", "description") ?? null,
      file_id: field(data, "fileId", "file_id") ?? null,
      file_type: field(data, "fileType", "file_type") ?? null,
      starts_on: field(data, "startsOn", "starts_on"),
      ends_on: field(data, "endsOn", "ends_on"),
      due_at: toIso(field(data, "dueAt", "due_at")),
      reminder_slots: field(data, "reminderSlots", "reminder_slots") ?? "",
      is_recurring: field(data, "isRecurring", "is_recurring") ? 1 : 0,
      recurrence_rule: field(data, "recurrenceRule", "recurrence_rule") ?? null,
      created_by: field(data, "createdBy", "created_by"),
      source_upload_id: sourceUploadId,
      created_at: now,
      updated_at: now,
    });
  } catch (error) {
    // A unique source upload lets a lost completion response return the existing assignment
    if (sourceUploadId) {
      const existing = await getAssignmentBySourceUpload(sourceUploadId);
      if (existing) return existing;
    }
    throw error;
  }
  return await getAssignment(id);
}

export async function getAssignment(assignmentId) {
  const row = await selectOne(sql`SELECT * FROM assignments WHERE ${eq("id", assignmentId)} LIMIT 1`);
  return normalizeAssignment(row);
}

export async function getAssignmentBySourceUpload(uploadId) {
  if (!uploadId) return null;
  const row = await selectOne(
    sql`SELECT * FROM assignments WHERE ${eq("source_upload_id", uploadId)} LIMIT 1`,
  );
  return normalizeAssignment(row);
}

export async function getActiveAssignmentsForUser(userId, now, includeHidden = false) {
  return await assignmentsForUser(userId, toIso(now), includeHidden, false);
}

export async function getPastAssignmentsForUser(userId, now, includeHidden = false) {
  return await assignmentsForUser(userId, toIso(now), includeHidden, true);
}

async function assignmentsForUser(userId, nowIso, includeHidden, past) {
  const conditions = [
    sql`m.user_id = ${userId}`,
    sql`m.role = ${"member"}`,
    sql`g.is_active = 1`,
    past ? sql`a.due_at < ${nowIso}` : sql`a.due_at >= ${nowIso}`,
  ];
  if (!includeHidden) {
    conditions.push(
      sql`a.id NOT IN (SELECT assignment_id FROM assignment_hides WHERE user_id = ${userId})`,
    );
  }
  const rows = await selectAll(sql`
    SELECT a.* FROM assignments a
    JOIN group_members m ON m.group_id = a.group_id
    JOIN groups g ON g.id = a.group_id
    WHERE ${and(...conditions)}
    ORDER BY a.due_at ${past ? sql`DESC` : sql`ASC`}
  `);
  return rows.map(normalizeAssignment);
}

export async function listAssignmentsForGroups(groupIds) {
  if (!groupIds || groupIds.length === 0) return [];
  const rows = await selectAll(
    sql`SELECT * FROM assignments WHERE ${inArray("group_id", groupIds)} ORDER BY due_at DESC`,
  );
  return rows.map(normalizeAssignment);
}

export const ASSIGNMENT_UPLOAD_KIND = "assignment";

// Assignment and submission uploads share storage but remain separate by kind
export async function createAssignmentUpload(data) {
  const now = isoUtc();
  try {
    await insertRow("submission_uploads", {
      upload_id: data.uploadId,
      user_id: data.userId,
      assignment_id: 0,
      kind: ASSIGNMENT_UPLOAD_KIND,
      payload_json: JSON.stringify(data.payload ?? {}),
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
  return await getAssignmentUpload(data.uploadId);
}

export async function getAssignmentUpload(uploadId) {
  return await selectOne(
    sql`SELECT * FROM submission_uploads WHERE ${eq("upload_id", uploadId)} LIMIT 1`,
  );
}

// Repeated chunks keep their original bytes and conflicting bytes cannot replace them
export async function saveAssignmentUploadChunk(uploadId, chunkIndex, data) {
  await execute(
    `INSERT INTO submission_upload_chunks (upload_id, chunk_index, data, created_at)
     SELECT :upload_id, :chunk_index, :data, :created_at
     WHERE EXISTS (
       SELECT 1 FROM submission_uploads
       WHERE upload_id = :upload_id AND kind = :kind AND state = 'uploading'
     )
     ON CONFLICT(upload_id, chunk_index)
     DO UPDATE SET data = excluded.data
     WHERE submission_upload_chunks.data = excluded.data`,
    {
      ":upload_id": uploadId,
      ":chunk_index": chunkIndex,
      ":data": data,
      ":kind": ASSIGNMENT_UPLOAD_KIND,
      ":created_at": isoUtc(),
    },
  );
  const count = await countAssignmentUploadChunks(uploadId);
  await execute(
    `UPDATE submission_uploads
     SET received_chunks = :received_chunks,
         last_error = NULL,
         updated_at = :updated_at
     WHERE upload_id = :upload_id AND kind = :kind AND state = 'uploading'`,
    {
      ":received_chunks": count,
      ":updated_at": isoUtc(),
      ":upload_id": uploadId,
      ":kind": ASSIGNMENT_UPLOAD_KIND,
    },
  );
  return count;
}

export async function getAssignmentUploadChunk(uploadId, chunkIndex) {
  return await selectOne(sql`
    SELECT chunk_index, data, created_at
    FROM submission_upload_chunks
    WHERE ${and(eq("upload_id", uploadId), eq("chunk_index", chunkIndex))}
    LIMIT 1
  `);
}

export async function countAssignmentUploadChunks(uploadId) {
  const row = await selectOne(sql`
    SELECT COUNT(*) AS count FROM submission_upload_chunks
    WHERE ${eq("upload_id", uploadId)}
  `);
  return Number(row?.count ?? 0);
}

// The completion token leases one owner and expired leases can be reclaimed
export async function claimAssignmentUpload(uploadId, token, staleBefore = null) {
  const now = isoUtc();
  const result = await execute(
    `UPDATE submission_uploads
     SET state = 'completing',
         completion_token = :token,
         updated_at = :updated_at
     WHERE upload_id = :upload_id
       AND kind = :kind
       AND (
         state = 'uploading'
         OR (state = 'completing' AND updated_at < :stale_before)
       )`,
    {
      ":token": token,
      ":updated_at": now,
      ":upload_id": uploadId,
      ":kind": ASSIGNMENT_UPLOAD_KIND,
      ":stale_before": staleBefore ?? now,
    },
  );
  const upload = await getAssignmentUpload(uploadId);
  return {
    claimed: Number(result?.rowsAffected ?? 0) > 0 && upload?.completion_token === token,
    upload,
  };
}

export async function releaseAssignmentUploadCompletion(uploadId, token) {
  await execute(
    `UPDATE submission_uploads
     SET state = 'uploading',
         completion_token = NULL,
         updated_at = :updated_at
     WHERE upload_id = :upload_id
       AND kind = :kind
       AND state = 'completing'
       AND completion_token = :token`,
    {
      ":updated_at": isoUtc(),
      ":upload_id": uploadId,
      ":kind": ASSIGNMENT_UPLOAD_KIND,
      ":token": token,
    },
  );
}

export async function setAssignmentUploadReceipt(uploadId, receipt) {
  const result = await execute(
    `UPDATE submission_uploads
     SET telegram_receipt = :telegram_receipt,
         delivery_state = 'receipt_received',
         updated_at = :updated_at
     WHERE upload_id = :upload_id AND kind = :kind`,
    {
      ":telegram_receipt": JSON.stringify(receipt ?? {}),
      ":updated_at": isoUtc(),
      ":upload_id": uploadId,
      ":kind": ASSIGNMENT_UPLOAD_KIND,
    },
  );
  return Number(result?.rowsAffected ?? 0) > 0;
}

export async function acceptAssignmentUpload(uploadId, assignmentId) {
  const result = await execute(
    `UPDATE submission_uploads
     SET assignment_id = :assignment_id,
         state = 'accepted',
         completion_token = NULL,
         updated_at = :updated_at
     WHERE upload_id = :upload_id AND kind = :kind`,
    {
      ":assignment_id": assignmentId,
      ":updated_at": isoUtc(),
      ":upload_id": uploadId,
      ":kind": ASSIGNMENT_UPLOAD_KIND,
    },
  );
  return Number(result?.rowsAffected ?? 0) > 0;
}

export async function deleteAssignments(assignmentIds) {
  if (!assignmentIds || assignmentIds.length === 0) return 0;

  const submissionRows = await selectAll(
    sql`SELECT id FROM submissions WHERE ${inArray("assignment_id", assignmentIds)}`,
  );
  const submissionIds = submissionRows.map((row) => row.id);
  if (submissionIds.length > 0) await deleteSubmissionRows(submissionIds);

  const reminders = inWhere("assignment_id", assignmentIds);
  await deleteRows("reminders", reminders.text, reminders.params);

  const hides = inWhere("assignment_id", assignmentIds);
  await deleteRows("assignment_hides", hides.text, hides.params);

  const cards = inWhere("assignment_id", assignmentIds);
  await updateRow("vocab_cards", { assignment_id: null, updated_at: isoUtc() }, cards.text, cards.params);

  const remaining = await selectAll(sql`SELECT id FROM assignments WHERE ${inArray("id", assignmentIds)}`);
  const removable = remaining.map((row) => row.id);
  if (removable.length > 0) {
    const rows = inWhere("id", removable);
    await deleteRows("assignments", rows.text, rows.params);
  }
  return removable.length;
}
