
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { apiCallsFor, resetApiMock, setApiResponse } from "sdk";

import * as schema from "../tgcloud/schema.js";
import { base64Encode } from "../tgcloud/lib/ai/base64.js";
import {
  LEGACY_UPLOAD_CHUNK_BYTES,
  MAX_SUBMISSION_BYTES,
  SUBMISSION_CHUNK_BYTES,
} from "../tgcloud/lib/api.js";
import { selectAll, sql } from "../tgcloud/lib/db.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import { getOrCreateGroup } from "../tgcloud/lib/repo/groups.js";
import { addMember } from "../tgcloud/lib/repo/members.js";
import { createAssignment } from "../tgcloud/lib/repo/assignments.js";
import { getReviewForSubmission, updateReviewStatus } from "../tgcloud/lib/repo/reviews.js";
import { createQuiz, listQuizzesForSubmission, recordQuizAnswer } from "../tgcloud/lib/repo/quizzes.js";
import {
  acceptReservedSubmission,
  claimSubmissionUpload,
  getSubmission,
  linkSubmissionUpload,
  listPendingSubmissionUploads,
  replaceSubmissionContent,
  reserveSubmissionForUpload,
  setSubmissionUploadAiState,
} from "../tgcloud/lib/repo/submissions.js";
import submitEndpoint from "../tgcloud/endpoints/submit.js";
import startExamEndpoint from "../tgcloud/endpoints/startExam.js";

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetApiMock();
  return database;
}

function activeWindow() {
  const now = Date.now();
  return {
    startsOn: new Date(now - 86400000).toISOString().slice(0, 10),
    endsOn: new Date(now + 3 * 86400000).toISOString().slice(0, 10),
    dueAt: new Date(now + 3 * 86400000).toISOString(),
  };
}

async function seedStudentAssignment() {
  const teacher = await getOrCreateUser(100, "teacher");
  const student = await getOrCreateUser(200, "student");
  const group = await getOrCreateGroup(-500, "class");
  await addMember(group.id, teacher.id, "admin");
  await addMember(group.id, student.id, "member");
  const assignment = await createAssignment({
    groupId: group.id,
    title: "homework",
    ...activeWindow(),
    reminderSlots: "evening",
    isRecurring: false,
    createdBy: teacher.id,
  });
  return { teacher, student, group, assignment };
}

function studentContext() {
  return { initData: { user: { id: 200, username: "student" } } };
}

async function storeChunks(assignment, content, uploadId, metadata = {}) {
  const totalChunks = Math.ceil(content.length / SUBMISSION_CHUNK_BYTES);
  const filename = metadata.filename ?? "homework.pdf";
  const mimeType = metadata.mimeType ?? "application/pdf";
  for (let index = 0; index < totalChunks; index += 1) {
    const start = index * SUBMISSION_CHUNK_BYTES;
    const chunk = content.subarray(start, Math.min(content.length, start + SUBMISSION_CHUNK_BYTES));
    await submitEndpoint(
      {
        action: "chunk",
        assignment_id: assignment.id,
        upload_id: uploadId,
        chunk_index: index,
        total_chunks: totalChunks,
        file_size: content.length,
        chunk_size: SUBMISSION_CHUNK_BYTES,
        filename,
        mime_type: mimeType,
        chunk_base64: base64Encode(chunk),
      },
      studentContext(),
    );
  }
  return totalChunks;
}

async function prepareAiUpload(assignment, uploadId, totalChunks) {
  const started = await submitEndpoint(
    {
      action: "ai_start",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  assert.equal(started.uploaded, true);
  assert.equal(started.complete, true);
  assert.equal(started.next_chunk_index, totalChunks);
}

test("a student can submit a five-megabyte file directly to Telegram", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const content = new Uint8Array(MAX_SUBMISSION_BYTES);
  content.set(new TextEncoder().encode("%PDF-1.4\n"));
  content.set(new TextEncoder().encode("\n%%EOF"), content.length - 6);
  for (let index = 9; index < content.length - 6; index += 1) {
    content[index] = (index * 31 + 7) & 255;
  }
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  setApiResponse("sendDocument", {
    message_id: 501,
    document: { file_id: "large-file", file_size: content.length },
  });
  setApiResponse("getFileContent", content);

  const uploadId = "upload_large_file_123";
  const totalChunks = Math.ceil(content.length / SUBMISSION_CHUNK_BYTES);
  for (let index = 0; index < totalChunks; index += 1) {
    const start = index * SUBMISSION_CHUNK_BYTES;
    const chunk = content.subarray(start, Math.min(content.length, start + SUBMISSION_CHUNK_BYTES));
    const result = await submitEndpoint(
      {
        action: "chunk",
        assignment_id: assignment.id,
        upload_id: uploadId,
        chunk_index: index,
        total_chunks: totalChunks,
        file_size: content.length,
        chunk_size: SUBMISSION_CHUNK_BYTES,
        filename: "homework.pdf",
        mime_type: "application/pdf",
        chunk_base64: base64Encode(chunk),
      },
      studentContext(),
    );
    assert.equal(result.upload_id, uploadId);
    assert.equal(result.received_chunks, index + 1);
  }

  const result = await submitEndpoint(
    {
      action: "complete",
      assignment_id: assignment.id,
      upload_id: uploadId,
      note: "the complete file",
    },
    studentContext(),
  );

  assert.equal(result.ai.available, false);
  assert.equal(result.ai.pending, true);
  assert.equal(result.upload_id, uploadId);

  const documentCalls = apiCallsFor("sendDocument");
  assert.equal(documentCalls.length, 1, "the homework file was not sent to Telegram");
  assert.equal(documentCalls[0].params.chat_id, 100);
  assert.equal(documentCalls[0].params.document.filename, "homework.pdf");
  assert.deepEqual(documentCalls[0].params.document.bytes, content);
  assert.equal(
    apiCallsFor("sendMessage").some((call) => call.params.reply_markup),
    false,
    "a file link was sent instead of the document",
  );

  const started = await submitEndpoint(
    {
      action: "ai_start",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  assert.equal(started.total_chunks, totalChunks);
  assert.equal(started.uploaded, true);
  assert.equal(started.complete, true);
  assert.equal(started.next_chunk_index, totalChunks);

  const legacyChunk = await submitEndpoint(
    {
      action: "ai_chunk",
      assignment_id: assignment.id,
      upload_id: uploadId,
      chunk_index: 0,
    },
    studentContext(),
  );
  assert.equal(legacyChunk.uploaded, true);
  assert.equal(legacyChunk.next_chunk_index, totalChunks);

  const generated = await submitEndpoint(
    {
      action: "ai_generate",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  assert.equal(generated.ai.available, true);
  assert.equal(generated.ai.pending, false);
  assert.ok(generated.ai.summary, "the five-megabyte submission has no AI summary");

  const finalized = await submitEndpoint(
    {
      action: "ai_finalize",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  assert.equal(finalized.finalized, true);
  assert.equal(finalized.ai.available, true);
  assert.equal(apiCallsFor("editMessageCaption").length, 1);
  assert.equal(apiCallsFor("editMessageText").length, 0);

  const exam = await startExamEndpoint(
    {
      submission_id: result.submission.id,
      count: 3,
      level: "n5",
      locale: "fa",
    },
    studentContext(),
  );
  assert.equal(exam.total, 3);
  assert.equal((await listQuizzesForSubmission(result.submission.id)).length, 3);

  const submissions = await selectAll(sql`
    SELECT file_size, transcript, file_type FROM submissions WHERE assignment_id = ${assignment.id}
  `);
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].file_size, content.length);
  assert.equal(submissions[0].transcript, "the complete file");
  assert.equal(submissions[0].file_type, "document");

  const uploads = await selectAll(sql`
    SELECT upload_id FROM submission_uploads WHERE upload_id = ${uploadId}
  `);
  const chunks = await selectAll(sql`
    SELECT upload_id FROM submission_upload_chunks WHERE upload_id = ${uploadId}
  `);
  assert.equal(uploads.length, 0, "the temporary upload was not removed");
  assert.equal(chunks.length, 0, "the temporary chunks were not removed");
});

test("a file below one megabyte is sent to Telegram with its inline summary", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const content = new Uint8Array(700 * 1024);
  content.set(new TextEncoder().encode("%PDF-1.4\n"));
  const uploadId = "upload_direct_below_megabyte_123";
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  setApiResponse("sendDocument", {
    message_id: 502,
    document: { file_id: "medium-file", file_size: content.length },
  });
  await storeChunks(assignment, content, uploadId);

  const completed = await submitEndpoint(
    {
      action: "complete",
      assignment_id: assignment.id,
      upload_id: uploadId,
      note: "medium direct file",
    },
    studentContext(),
  );
  assert.equal(completed.ai.pending, false);
  assert.equal(completed.ai.available, true);
  assert.equal(apiCallsFor("sendDocument").length, 1);
  assert.equal(
    apiCallsFor("sendMessage").some((call) => call.params.reply_markup),
    false,
  );

  const acknowledged = await submitEndpoint(
    {
      action: "ack",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  assert.equal(acknowledged.retained, false);
  const retained = await selectAll(sql`
    SELECT upload_id FROM submission_uploads WHERE upload_id = ${uploadId}
  `);
  assert.equal(retained.length, 0);
});

test("the exam uses the direct Telegram file", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const content = new Uint8Array(2 * 1024 * 1024 + 19);
  content.set(new TextEncoder().encode("%PDF-1.4\n"));
  content.set(new TextEncoder().encode("\n%%EOF"), content.length - 6);
  const uploadId = "upload_direct_exam_123";
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  setApiResponse("sendDocument", {
    message_id: 503,
    document: { file_id: "exam-file", file_size: content.length },
  });
  setApiResponse("getFileContent", content);
  await storeChunks(assignment, content, uploadId);

  const completed = await submitEndpoint(
    {
      action: "complete",
      assignment_id: assignment.id,
      upload_id: uploadId,
      note: "exam file",
    },
    studentContext(),
  );
  assert.equal(completed.ai.pending, true);

  const exam = await startExamEndpoint(
    {
      submission_id: completed.submission.id,
      count: 3,
      level: "n5",
      locale: "fa",
    },
    studentContext(),
  );
  assert.equal(exam.total, 3);
  assert.equal((await listQuizzesForSubmission(completed.submission.id)).length, 3);
  assert.equal(apiCallsFor("getFileContent").length, 1);
});

test("repeating complete sends the homework to the teacher only once", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const content = new TextEncoder().encode("%PDF-1.4\nsmall");
  const uploadId = "upload_repeat_complete_123";
  setApiResponse("sendDocument", {
    message_id: 601,
    document: { file_id: "small-file", file_size: content.length },
  });
  await storeChunks(assignment, content, uploadId);

  const input = {
    action: "complete",
    assignment_id: assignment.id,
    upload_id: uploadId,
    note: "once",
  };
  const first = await submitEndpoint(input, studentContext());
  const second = await submitEndpoint(input, studentContext());

  assert.equal(first.submission.id, second.submission.id);
  assert.equal(apiCallsFor("sendDocument").length, 1);
});

test("concurrent complete calls never send duplicate homework", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const content = new TextEncoder().encode("%PDF-1.4\nconcurrent");
  const uploadId = "upload_concurrent_complete_123";
  setApiResponse("sendDocument", {
    message_id: 602,
    document: { file_id: "concurrent-file", file_size: content.length },
  });
  await storeChunks(assignment, content, uploadId);

  const input = {
    action: "complete",
    assignment_id: assignment.id,
    upload_id: uploadId,
    note: "once",
  };
  const results = await Promise.allSettled([
    submitEndpoint(input, studentContext()),
    submitEndpoint(input, studentContext()),
  ]);

  assert.equal(apiCallsFor("sendDocument").length, 1);
  const rejected = results.filter((result) => result.status === "rejected");
  assert.ok(rejected.length <= 1);
  if (rejected.length === 1) {
    assert.equal(rejected[0].reason?.parameters?.code, "upload_in_progress");
  }
});

test("a reserved submission is not reported as accepted while completion is running", async () => {
  freshDatabase();
  const { assignment, student } = await seedStudentAssignment();
  const content = new TextEncoder().encode("%PDF-1.4\nreserved");
  const uploadId = "upload_reserved_status_123";
  await storeChunks(assignment, content, uploadId);

  const reservation = await reserveSubmissionForUpload({
    uploadId,
    assignmentId: assignment.id,
    userId: student.id,
    transcript: "",
  });
  assert.ok(reservation.reserved);
  await linkSubmissionUpload(uploadId, reservation.submission.id, 1);
  await claimSubmissionUpload(uploadId, "completion-token", new Date(0).toISOString());

  const status = await submitEndpoint(
    {
      action: "status",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  assert.equal(status.submission_id, reservation.submission.id);
  assert.equal(status.delivery_state, "reserved");
  assert.equal(status.result, undefined, "a reserved submission was reported as accepted");
});

test("an accepted large file stays pending when completion stopped before its review", async () => {
  freshDatabase();
  const { assignment, student } = await seedStudentAssignment();
  const content = new Uint8Array(1024 * 1024 + 23);
  content.set(new TextEncoder().encode("%PDF-1.4\n"));
  const uploadId = "upload_accepted_before_review_123";
  await storeChunks(assignment, content, uploadId);

  const reservation = await reserveSubmissionForUpload({
    uploadId,
    assignmentId: assignment.id,
    userId: student.id,
    transcript: "",
  });
  assert.ok(reservation.reserved);
  await linkSubmissionUpload(uploadId, reservation.submission.id, 1);
  const receipt = {
    chat_id: 100,
    message_id: 650,
    file_id: "accepted-file",
    file_type: "document",
    file_size: content.length,
    report_messages: [],
  };

  // The invocation stops after Telegram delivery and before review and AI state initialization
  const accepted = await acceptReservedSubmission(
    uploadId,
    reservation.submission.id,
    1,
    receipt,
    { aiPending: true },
  );
  assert.ok(accepted);
  const beforeRepair = await selectAll(sql`
    SELECT ai_state FROM submission_uploads WHERE upload_id = ${uploadId}
  `);
  assert.equal(beforeRepair[0].ai_state, "pending");

  const status = await submitEndpoint(
    {
      action: "status",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  assert.equal(status.result?.submission?.id, reservation.submission.id);
  assert.equal(status.result?.ai?.available, false);
  assert.equal(status.result?.ai?.pending, true);
  const review = await getReviewForSubmission(reservation.submission.id);
  assert.ok(review, "the accepted submission has no repairable review");
  assert.equal(review.status, "pending");
});

test("a failed AI job stays discoverable for a later retry", async () => {
  freshDatabase();
  const { assignment, student } = await seedStudentAssignment();
  const content = new Uint8Array(1024 * 1024 + 29);
  content.set(new TextEncoder().encode("%PDF-1.4\n"));
  const uploadId = "upload_failed_ai_job_123";
  await storeChunks(assignment, content, uploadId);
  const reservation = await reserveSubmissionForUpload({
    uploadId,
    assignmentId: assignment.id,
    userId: student.id,
    transcript: "",
  });
  await linkSubmissionUpload(uploadId, reservation.submission.id, 1);
  await acceptReservedSubmission(
    uploadId,
    reservation.submission.id,
    1,
    {
      chat_id: 100,
      message_id: 651,
      file_id: "accepted-file",
      file_type: "document",
      file_size: content.length,
      report_messages: [],
    },
    { aiPending: true },
  );
  await setSubmissionUploadAiState(uploadId, "failed");

  const pending = await listPendingSubmissionUploads(
    student.id,
    new Date(Date.now() + 1000).toISOString(),
  );
  assert.ok(
    pending.some((row) => row.upload_id === uploadId),
    "the failed AI job became invisible",
  );
});

test("a large Office document receives the same staged AI summary", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const content = new Uint8Array(1024 * 1024 + 31);
  content.set(new TextEncoder().encode("PK\x03\x04"));
  const uploadId = "upload_large_docx_123";
  setApiResponse("sendDocument", {
    message_id: 604,
    document: { file_id: "office-file", file_size: content.length },
  });
  const totalChunks = await storeChunks(assignment, content, uploadId, {
    filename: "homework.docx",
    mimeType: "application/octet-stream",
  });

  const completed = await submitEndpoint(
    {
      action: "complete",
      assignment_id: assignment.id,
      upload_id: uploadId,
      note: "office homework",
    },
    studentContext(),
  );
  assert.equal(completed.ai.pending, true);
  await prepareAiUpload(assignment, uploadId, totalChunks);
  const generated = await submitEndpoint(
    {
      action: "ai_generate",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  assert.equal(generated.ai.available, true);
  assert.ok(generated.ai.summary);
  const rows = await selectAll(sql`
    SELECT mime_type, ai_state FROM submission_uploads WHERE upload_id = ${uploadId}
  `);
  assert.equal(
    rows[0].mime_type,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
});

test("a repeated chunk with different bytes is rejected", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const firstBytes = new Uint8Array(32);
  const secondBytes = new Uint8Array(32);
  secondBytes[0] = 1;
  const uploadId = "upload_changed_chunk_123";
  const input = {
    action: "chunk",
    assignment_id: assignment.id,
    upload_id: uploadId,
    chunk_index: 0,
    total_chunks: 1,
    file_size: firstBytes.length,
    chunk_size: SUBMISSION_CHUNK_BYTES,
    filename: "changed.pdf",
    mime_type: "application/pdf",
    chunk_base64: base64Encode(firstBytes),
  };

  await submitEndpoint(input, studentContext());
  await assert.rejects(
    () => submitEndpoint(
      { ...input, chunk_base64: base64Encode(secondBytes) },
      studentContext(),
    ),
    (error) => {
      assert.equal(error?.parameters?.code, "upload_chunk_mismatch");
      return true;
    },
  );
});

test("a canceled upload rejects a late chunk", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const content = new Uint8Array(64);
  const uploadId = "upload_canceled_late_chunk_123";
  const input = {
    action: "chunk",
    assignment_id: assignment.id,
    upload_id: uploadId,
    chunk_index: 0,
    total_chunks: 1,
    file_size: content.length,
    chunk_size: SUBMISSION_CHUNK_BYTES,
    filename: "canceled.pdf",
    mime_type: "application/pdf",
    chunk_base64: base64Encode(content),
  };

  await submitEndpoint(input, studentContext());
  await submitEndpoint(
    { action: "cancel", assignment_id: assignment.id, upload_id: uploadId },
    studentContext(),
  );
  await assert.rejects(
    () => submitEndpoint(input, studentContext()),
    (error) => {
      assert.equal(error?.parameters?.code, "upload_not_accepting_chunks");
      return true;
    },
  );
});

test("an old AI job cannot attach its summary to a replaced submission", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const content = new Uint8Array(1024 * 1024 + 17);
  content.set(new TextEncoder().encode("%PDF-1.4\n"));
  const uploadId = "upload_replaced_staged_123";
  setApiResponse("sendDocument", {
    message_id: 603,
    document: { file_id: "old-file", file_size: content.length },
  });
  const totalChunks = await storeChunks(assignment, content, uploadId);
  const completed = await submitEndpoint(
    {
      action: "complete",
      assignment_id: assignment.id,
      upload_id: uploadId,
      note: "old file",
    },
    studentContext(),
  );
  await prepareAiUpload(assignment, uploadId, totalChunks);

  const oldSubmission = await getSubmission(completed.submission.id);
  await replaceSubmissionContent(
    oldSubmission,
    604,
    "new-file",
    "document",
    content.length,
    new Date().toISOString(),
    "new file",
  );

  await assert.rejects(
    () => submitEndpoint(
      {
        action: "ai_generate",
        assignment_id: assignment.id,
        upload_id: uploadId,
      },
      studentContext(),
    ),
    (error) => {
      assert.equal(error?.parameters?.code, "submission_replaced");
      return true;
    },
  );
  assert.equal(completed.submission.id, oldSubmission.id);
});

test("a late AI summary preserves the quiz status and score", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const content = new Uint8Array(1024 * 1024 + 19);
  content.set(new TextEncoder().encode("%PDF-1.4\n"));
  const uploadId = "upload_quiz_staged_123";
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  setApiResponse("sendDocument", {
    message_id: 605,
    document: { file_id: "quiz-file", file_size: content.length },
  });
  const totalChunks = await storeChunks(assignment, content, uploadId);
  const completed = await submitEndpoint(
    {
      action: "complete",
      assignment_id: assignment.id,
      upload_id: uploadId,
      note: "quiz file",
    },
    studentContext(),
  );

  const review = await getReviewForSubmission(completed.submission.id);
  const quiz = await createQuiz(
    completed.submission.id,
    "question",
    ["a", "b", "c", "d"],
    0,
    null,
    0,
  );
  await recordQuizAnswer(quiz.id, 0, true);
  await updateReviewStatus(review.id, "quiz_ready");

  await prepareAiUpload(assignment, uploadId, totalChunks);
  await submitEndpoint(
    {
      action: "ai_generate",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  await submitEndpoint(
    {
      action: "ai_finalize",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );

  const updatedReview = await getReviewForSubmission(completed.submission.id);
  assert.equal(updatedReview.status, "quiz_ready");
  assert.ok(updatedReview.ai_summary);
  const caption = apiCallsFor("editMessageCaption").at(-1)?.params?.caption ?? "";
  assert.match(caption, /امتیاز آزمون/);
});

test("repeating the same chunk is idempotent", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const chunk = new Uint8Array(SUBMISSION_CHUNK_BYTES);
  const uploadId = "upload_repeated_chunk_123";
  const input = {
    action: "chunk",
    assignment_id: assignment.id,
    upload_id: uploadId,
    chunk_index: 0,
    total_chunks: 1,
    file_size: chunk.length,
    chunk_size: SUBMISSION_CHUNK_BYTES,
    filename: "retry.pdf",
    mime_type: "application/pdf",
    chunk_base64: base64Encode(chunk),
  };

  const first = await submitEndpoint(input, studentContext());
  const second = await submitEndpoint(input, studentContext());

  assert.equal(first.received_chunks, 1);
  assert.equal(second.received_chunks, 1);
  const rows = await selectAll(sql`
    SELECT chunk_index FROM submission_upload_chunks WHERE upload_id = ${uploadId}
  `);
  assert.equal(rows.length, 1);
});

test("a cached old client can still send 480 KiB chunks", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const fileSize = LEGACY_UPLOAD_CHUNK_BYTES + 17;
  const chunk = new Uint8Array(LEGACY_UPLOAD_CHUNK_BYTES);
  const uploadId = "upload_legacy_client_123";

  const result = await submitEndpoint(
    {
      action: "chunk",
      assignment_id: assignment.id,
      upload_id: uploadId,
      chunk_index: 0,
      total_chunks: 2,
      file_size: fileSize,
      filename: "old-client.pdf",
      mime_type: "application/pdf",
      chunk_base64: base64Encode(chunk),
    },
    studentContext(),
  );

  assert.equal(result.received_chunks, 1);
  assert.equal(result.total_chunks, 2);

  const cancelled = await submitEndpoint(
    {
      action: "cancel",
      assignment_id: assignment.id,
      upload_id: uploadId,
    },
    studentContext(),
  );
  assert.equal(cancelled.cancelled, true);
});

test("the diagnostic keeps the raw bridge error", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();
  const uploadId = "upload_diagnostic_error_123";

  await submitEndpoint(
    {
      action: "diagnostic",
      assignment_id: assignment.id,
      upload_id: uploadId,
      file_size: 1024,
      total_chunks: 1,
      chunk_index: 0,
      filename: "failed.pdf",
      mime_type: "application/pdf",
      error_type: "ENDPOINT_ERROR",
      error_code: "request_too_large",
      error_status: 413,
      error_message: "the host rejected the request",
      error_parameters: JSON.stringify({ code: "request_too_large", status: 413 }),
    },
    studentContext(),
  );

  const rows = await selectAll(sql`
    SELECT state, last_error FROM submission_uploads WHERE upload_id = ${uploadId}
  `);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].state, "canceled");
  const detail = JSON.parse(rows[0].last_error);
  assert.equal(detail.type, "ENDPOINT_ERROR");
  assert.equal(detail.code, "request_too_large");
  assert.equal(detail.status, 413);
  assert.equal(detail.message, "the host rejected the request");
  assert.equal(detail.parameters.status, 413);
});

test("the chunked endpoint refuses a student file larger than five megabytes", async () => {
  freshDatabase();
  const { assignment } = await seedStudentAssignment();

  await assert.rejects(
    () =>
      submitEndpoint(
        {
          action: "chunk",
          assignment_id: assignment.id,
          upload_id: "upload_too_large_123",
          chunk_index: 0,
          total_chunks: 12,
          file_size: MAX_SUBMISSION_BYTES + 1,
          filename: "too-large.bin",
          mime_type: "application/octet-stream",
          chunk_base64: "",
        },
        studentContext(),
      ),
    (error) => {
      assert.equal(error.type, "ENDPOINT_ERROR");
      assert.equal(error.parameters.code, "file_too_large");
      assert.equal(error.parameters.status, 413);
      return true;
    },
  );
});
