
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { base64Decode } from "../tgcloud/lib/ai/base64.js";

globalThis.window = { Telegram: { WebApp: { initData: "" } } };

const {
  api,
  ApiError,
  authHeader,
  setRequestTimeout,
  setSubmissionChunkIntervalMs,
} = await import("../webapp/static/js/api.js");
const { ASSIGNMENT_CHUNK_BYTES, SUBMISSION_CHUNK_BYTES } = await import("../webapp/static/js/upload.js");

// Tests bypass transport pacing to exercise request state without delays
setSubmissionChunkIntervalMs(0);

function installServerless(handler) {
  const calls = [];
  globalThis.window.Telegram.WebApp.Serverless = {
    call(name, input, callback) {
      calls.push({ name, input });
      handler(name, input, callback);
    },
  };
  return calls;
}

function removeServerless() {
  delete globalThis.window.Telegram.WebApp.Serverless;
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

test("local dev without Telegram uses the fetch transport", async () => {
  removeServerless();
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push({ url, options });
    return jsonResponse({ user: { id: 1 } });
  };

  const data = await api.me();

  assert.deepEqual(data, { user: { id: 1 } });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "/api/me");
  assert.equal(seen[0].options.method, "GET");
  assert.equal(seen[0].options.headers.Authorization, authHeader());
  assert.equal(seen[0].options.headers.Authorization, "dev local");
});

test("local dev sends JSON bodies with the auth header", async () => {
  removeServerless();
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push({ url, options });
    return jsonResponse({ removed: 1 });
  };

  await api.decide(7, "approve", "خوب است");

  assert.equal(seen[0].url, "/api/review/7");
  assert.equal(seen[0].options.method, "POST");
  assert.equal(seen[0].options.headers["Content-Type"], "application/json");
  assert.equal(seen[0].options.headers.Authorization, authHeader());
  assert.deepEqual(JSON.parse(seen[0].options.body), {
    action: "approve",
    note: "خوب است",
  });
});

test("serverless calls the mapped endpoint with the mapped input", async () => {
  const calls = installServerless((name, input, callback) => callback(null, { ok: name }));
  globalThis.fetch = async () => {
    throw new Error("fetch must not be used on the serverless path");
  };

  const expected = [
    ["me", {}, () => api.me()],
    ["assignments", { history: true }, () => api.assignments(true)],
    ["assignment", { id: 12 }, () => api.assignment(12)],
    ["groups", {}, () => api.groups()],
    ["exam", { submission_id: 5 }, () => api.exam(5)],
    [
      "startExam",
      { submission_id: 5, count: 3, level: "n5", locale: "fa" },
      () => api.startExam(5, 3, "n5", "fa"),
    ],
    [
      "answer",
      { submission_id: 5, order_index: 2, answer: 1 },
      () => api.answer(5, 2, 1),
    ],
    ["revise", { submission_id: 5 }, () => api.revise(5)],
    ["skipExam", { submission_id: 5 }, () => api.skipExam(5)],
    ["reviewQueue", {}, () => api.reviewQueue()],
    ["reviewQueue", { group_id: 3 }, () => api.reviewQueue(3)],
    [
      "reviewQueue",
      { summary_only: true },
      () => api.reviewQueue(null, { summaryOnly: true }),
    ],
    ["sendFile", { kind: "submission", id: 5 }, () => api.sendFile("submission", 5)],
    [
      "decide",
      { submission_id: 5, action: "approve", note: "ok" },
      () => api.decide(5, "approve", "ok"),
    ],
    ["deleteScope", {}, () => api.deleteScope()],
    [
      "runDelete",
      { assignment_ids: [1, 2] },
      () => api.runDelete([1, 2]),
    ],
    ["preferences", { locale: "fa" }, () => api.preferences({ locale: "fa" })],
    ["vocab", { q: "cat", limit: 10 }, () => api.vocab({ q: "cat", limit: 10 })],
    ["vocabDue", { limit: 5 }, () => api.vocabDue(5)],
    ["vocabStats", {}, () => api.vocabStats()],
    [
      "vocabCreate",
      { word_en: "cat", translation_fa: "گربه" },
      () => api.vocabCreate({ word_en: "cat", translation_fa: "گربه" }),
    ],
    ["vocabReview", { card_id: 3, grade: 2 }, () => api.vocabReview(3, 2)],
    ["vocabDelete", { card_id: 3 }, () => api.vocabDelete(3)],
  ];

  for (const [name, input, call] of expected) {
    await call();
    const last = calls[calls.length - 1];
    assert.equal(last.name, name);
    assert.deepEqual(last.input, input);
  }
  assert.equal(calls.length, expected.length);
});

test("serverless omits optional keys that were not given", async () => {
  const calls = installServerless((name, input, callback) => callback(null, {}));

  await api.vocab();
  await api.vocabDue();
  await api.assignments();

  assert.deepEqual(calls[0].input, {});
  assert.deepEqual(calls[1].input, {});
  assert.deepEqual(calls[2].input, { history: false });
});

test("serverless sends the student file in chunks and then completes the upload", async () => {
  const calls = installServerless((name, input, callback) =>
    callback(null, { submission: { id: 4 } }),
  );
  const progress = [];
  const file = new File(["hi"], "a.txt", { type: "text/plain" });

  const data = await api.submit(9, file, "note", {
    onProgress: (ratio) => progress.push(ratio),
  });

  assert.deepEqual(data, { submission: { id: 4 } });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].name, "submit");
  assert.equal(calls[0].input.action, "chunk");
  assert.equal(calls[0].input.assignment_id, 9);
  assert.equal(calls[0].input.chunk_index, 0);
  assert.equal(calls[0].input.total_chunks, 1);
  assert.equal(calls[0].input.file_size, 2);
  assert.equal(calls[0].input.chunk_size, SUBMISSION_CHUNK_BYTES);
  assert.equal(calls[0].input.chunk_base64, "aGk=");
  assert.equal(calls[0].input.filename, "a.txt");
  assert.equal(calls[0].input.mime_type, "text/plain");
  assert.match(calls[0].input.upload_id, /^[A-Za-z0-9_-]{8,96}$/);

  assert.equal(calls[1].name, "submit");
  assert.equal(calls[1].input.action, "complete");
  assert.equal(calls[1].input.assignment_id, 9);
  assert.equal(calls[1].input.upload_id, calls[0].input.upload_id);
  assert.equal(calls[1].input.note, "note");
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.length >= 2, "progress must move beyond 0");
  for (let i = 1; i < progress.length; i += 1) {
    assert.ok(progress[i] >= progress[i - 1], "progress must be monotonic");
    assert.ok(progress[i] >= 0 && progress[i] <= 1, "progress out of range");
  }
});

test("serverless accepts a five-megabyte student file without changing a byte", async () => {
  const calls = installServerless((name, input, callback) =>
    callback(null, { submission: { id: 5 } }),
  );
  const content = new Uint8Array(5 * 1024 * 1024);
  for (let index = 0; index < content.length; index += 1) {
    content[index] = (index * 31 + 7) & 255;
  }
  const file = new File([content], "homework.pdf", { type: "application/pdf" });

  await api.submit(10, file, "five megabytes");

  const chunks = calls.filter((call) => call.input.action === "chunk");
  assert.equal(chunks.length, 16);
  assert.ok(chunks.every((call) => call.input.chunk_size === SUBMISSION_CHUNK_BYTES));
  assert.ok(chunks.every((call) => call.input.chunk_base64.length < 500 * 1024));

  const decoded = new Uint8Array(content.length);
  let offset = 0;
  for (const call of chunks) {
    const bytes = base64Decode(call.input.chunk_base64);
    decoded.set(bytes, offset);
    offset += bytes.length;
  }
  assert.equal(offset, content.length);
  assert.equal(
    createHash("sha256").update(decoded).digest("hex"),
    createHash("sha256").update(content).digest("hex"),
    "the uploaded bytes changed",
  );

  const complete = calls.at(-1);
  assert.equal(complete.input.action, "complete");
  assert.equal(complete.input.note, "five megabytes");
});

test("a large accepted submission runs the staged AI actions in order", async () => {
  const calls = installServerless((name, input, callback) => {
    if (input.action === "chunk") {
      callback(null, { received_chunks: input.chunk_index + 1 });
      return;
    }
    if (input.action === "complete") {
      callback(null, {
        submission: { id: 44 },
        upload_id: "upload_large_staged_123",
        ai: { available: false, pending: true },
      });
      return;
    }
    if (input.action === "ai_start") {
      callback(null, { total_chunks: 4, next_chunk_index: 4, uploaded: true, complete: true });
      return;
    }
    if (input.action === "ai_chunk") {
      callback(null, {
        total_chunks: 4,
        next_chunk_index: input.chunk_index + 1,
      });
      return;
    }
    if (input.action === "ai_generate") {
      callback(null, {
        ai: { available: true, summary: "خلاصهٔ فایل", topic: "grammar", pending: false },
      });
      return;
    }
    if (input.action === "ai_finalize") {
      callback(null, { finalized: true });
      return;
    }
    callback(null, {});
  });
  const file = new File(
    [new Uint8Array(1024 * 1024 + 1)],
    "large.pdf",
    { type: "application/pdf" },
  );

  const result = await api.submit(12, file, "large file");

  assert.equal(result.ai.available, true);
  assert.equal(result.ai.summary, "خلاصهٔ فایل");
  const actions = calls.map((call) => call.input.action);
  assert.deepEqual(actions, [
    "chunk",
    "chunk",
    "chunk",
    "chunk",
    "complete",
    "ai_start",
    "ai_generate",
    "ai_finalize",
  ]);
});

test("status recovery continues after a transient failure", async () => {
  let statusAttempts = 0;
  const calls = installServerless((name, input, callback) => {
    if (input.action === "chunk") {
      callback(null, { received_chunks: input.chunk_index + 1 });
      return;
    }
    if (input.action === "complete") {
      callback({ type: "INTERNAL", message: "the complete response was lost" });
      return;
    }
    if (input.action === "status") {
      statusAttempts += 1;
      if (statusAttempts === 1) {
        callback({ type: "INTERNAL", message: "temporary status failure" });
        return;
      }
      callback(null, {
        result: {
          submission: { id: 48 },
          upload_id: "upload_recovered_status_123",
          ai: { available: false, pending: true },
        },
      });
      return;
    }
    if (input.action === "ai_start") {
      callback(null, { total_chunks: 4, next_chunk_index: 4, uploaded: true, complete: true });
      return;
    }
    if (input.action === "ai_generate") {
      callback(null, {
        ai: { available: true, summary: "خلاصهٔ بازیابی‌شده", topic: "grammar", pending: false },
      });
      return;
    }
    callback(null, {});
  });
  const file = new File(
    [new Uint8Array(1024 * 1024 + 1)],
    "recovered.pdf",
    { type: "application/pdf" },
  );

  const result = await api.submit(16, file, null);

  assert.equal(statusAttempts, 2);
  assert.equal(result.submission.id, 48);
  assert.equal(result.ai.available, true);
  assert.equal(result.ai.summary, "خلاصهٔ بازیابی‌شده");
  const actions = calls.map((call) => call.input.action);
  assert.deepEqual(actions, [
    "chunk",
    "chunk",
    "chunk",
    "chunk",
    "complete",
    "status",
    "status",
    "ai_start",
    "ai_generate",
    "ai_finalize",
  ]);
});

test("an AI failure keeps the accepted homework result", async () => {
  installServerless((name, input, callback) => {
    if (input.action === "chunk") {
      callback(null, { received_chunks: input.chunk_index + 1 });
      return;
    }
    if (input.action === "complete") {
      callback(null, {
        submission: { id: 45 },
        upload_id: "upload_accepted_staged_123",
        ai: { available: false, pending: true },
      });
      return;
    }
    if (input.action === "ai_start") {
      callback(null, { total_chunks: 4, next_chunk_index: 4, uploaded: true, complete: true });
      return;
    }
    if (input.action === "ai_chunk") {
      callback(null, {
        total_chunks: 4,
        next_chunk_index: input.chunk_index + 1,
      });
      return;
    }
    if (input.action === "ai_generate") {
      callback({
        type: "ENDPOINT_ERROR",
        message: "the model rejected this file",
        parameters: { code: "model_rejected", status: 422 },
      });
      return;
    }
    callback(null, {});
  });
  const file = new File(
    [new Uint8Array(1024 * 1024 + 1)],
    "accepted.pdf",
    { type: "application/pdf" },
  );

  await assert.rejects(api.submit(13, file, null), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, "model_rejected");
    assert.equal(error.acceptedResult?.submission?.id, 45);
    assert.equal(error.acceptedResult?.ai?.pending, true);
    return true;
  });
});

test("canceling during completion lets the atomic acceptance finish", async () => {
  let completeCallback = null;
  const calls = installServerless((name, input, callback) => {
    if (input.action === "chunk") {
      callback(null, { received_chunks: input.chunk_index + 1 });
      return;
    }
    if (input.action === "complete") {
      completeCallback = callback;
      return;
    }
    callback(null, {});
  });
  const cancelRef = {};
  const file = new File(["complete me"], "complete.txt", { type: "text/plain" });

  const promise = api.submit(15, file, null, { cancelRef });
  await new Promise((resolve) => setTimeout(resolve, 0));
  cancelRef.cancel();
  completeCallback(null, {
    submission: { id: 47 },
    upload_id: "upload_complete_cancel_123",
    ai: { available: true, summary: "ready", pending: false },
  });

  const result = await promise;
  assert.equal(result.submission.id, 47);
  assert.equal(calls.some((call) => call.input.action === "cancel"), false);
});

test("canceling during the AI stage does not discard the accepted homework", async () => {
  const calls = installServerless((name, input, callback) => {
    if (input.action === "chunk") {
      callback(null, { received_chunks: input.chunk_index + 1 });
      return;
    }
    if (input.action === "complete") {
      callback(null, {
        submission: { id: 46 },
        upload_id: "upload_cancel_staged_123",
        ai: { available: false, pending: true },
      });
      return;
    }
    if (input.action === "ai_start") return;
    callback(null, {});
  });
  const cancelRef = {};
  const file = new File(
    [new Uint8Array(1024 * 1024 + 1)],
    "cancel.pdf",
    { type: "application/pdf" },
  );

  const promise = api.submit(14, file, null, { cancelRef });
  while (!calls.some((call) => call.input.action === "ai_start")) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  cancelRef.cancel();

  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, "cancelled");
    assert.equal(error.acceptedResult?.submission?.id, 46);
    return true;
  });
  assert.equal(calls.some((call) => call.input.action === "cancel"), false);
});

test("a transient server error retries the same upload chunk", async () => {
  let chunkAttempts = 0;
  const calls = installServerless((name, input, callback) => {
    if (input.action === "chunk") {
      chunkAttempts += 1;
      if (chunkAttempts === 1) {
        callback({ type: "INTERNAL", message: "temporary server failure" });
        return;
      }
    }
    callback(null, { submission: { id: 6 } });
  });
  const file = new File(["retry me"], "retry.txt", { type: "text/plain" });

  await api.submit(11, file, "retry");

  const chunkCalls = calls.filter((call) => call.input.action === "chunk");
  assert.equal(chunkAttempts, 2);
  assert.equal(chunkCalls.length, 2);
  assert.equal(chunkCalls[0].input.chunk_index, chunkCalls[1].input.chunk_index);
  assert.equal(chunkCalls[0].input.chunk_base64, chunkCalls[1].input.chunk_base64);
  assert.equal(calls.at(-1).input.action, "complete");
});

test("an invalid chunk is not retried", async () => {
  const calls = installServerless((name, input, callback) =>
    callback({
      type: "ENDPOINT_ERROR",
      message: "invalid chunk",
      parameters: { code: "invalid_upload_chunk", status: 400 },
    }),
  );
  const file = new File(["do not retry"], "invalid.txt", { type: "text/plain" });

  await assert.rejects(api.submit(12, file, null), (error) =>
    error instanceof ApiError && error.code === "invalid_upload_chunk",
  );
  assert.equal(calls.filter((call) => call.input.action === "chunk").length, 1);
  const diagnostic = calls.find((call) => call.input.action === "diagnostic");
  assert.ok(diagnostic, "the raw bridge error was not recorded");
  assert.equal(diagnostic.input.error_type, "ENDPOINT_ERROR");
  assert.equal(diagnostic.input.error_code, "invalid_upload_chunk");
  assert.equal(diagnostic.input.error_status, 400);
  assert.equal(diagnostic.input.error_message, "invalid chunk");
  assert.deepEqual(JSON.parse(diagnostic.input.error_parameters), {
    code: "invalid_upload_chunk",
    status: 400,
  });
});

test("serverless createAssignment keeps the fields and uploads the file in chunks", async () => {
  const calls = installServerless((name, input, callback) => callback(null, { ok: true }));
  const file = new File(["hi"], "a.txt", { type: "text/plain" });

  await api.createAssignment(
    {
      group_id: 2,
      title: "تکلیف",
      description: "",
      starts_on: "2026-01-01",
      ends_on: "2026-01-02",
      reminder_slots: "evening",
    },
    file,
  );

  assert.equal(calls.length, 2);
  assert.equal(calls[0].name, "createAssignment");
  assert.equal(calls[0].input.action, "attachment_chunk");
  assert.equal(calls[0].input.group_id, 2);
  assert.equal(calls[0].input.title, "تکلیف");
  assert.equal(calls[0].input.description, "");
  assert.equal(calls[0].input.starts_on, "2026-01-01");
  assert.equal(calls[0].input.ends_on, "2026-01-02");
  assert.equal(calls[0].input.reminder_slots, "evening");
  assert.equal(calls[0].input.chunk_index, 0);
  assert.equal(calls[0].input.total_chunks, 1);
  assert.equal(calls[0].input.file_size, 2);
  assert.equal(calls[0].input.chunk_size, ASSIGNMENT_CHUNK_BYTES);
  assert.equal(calls[0].input.chunk_base64, "aGk=");
  assert.equal(calls[0].input.filename, "a.txt");
  assert.equal(calls[0].input.mime_type, "text/plain");
  assert.match(calls[0].input.upload_id, /^[A-Za-z0-9_-]{8,96}$/);

  assert.equal(calls[1].name, "createAssignment");
  assert.deepEqual(calls[1].input, {
    action: "attachment_complete",
    upload_id: calls[0].input.upload_id,
  });
});

test("serverless keeps every byte of a teacher file across the chunk transport", async () => {
  const calls = installServerless((name, input, callback) => callback(null, { ok: true }));
  const content = new Uint8Array(70001);
  for (let index = 0; index < content.length; index += 1) {
    content[index] = (index * 31 + 7) & 255;
  }
  const file = new File([content], "large.bin", { type: "application/octet-stream" });

  await api.createAssignment(
    {
      group_id: 2,
      title: "تکلیف",
      description: "",
      starts_on: "2026-01-01",
      ends_on: "2026-01-02",
      reminder_slots: "evening",
    },
    file,
  );

  const chunks = calls.filter((call) => call.input.action === "attachment_chunk");
  const decoded = new Uint8Array(content.length);
  let offset = 0;
  for (const call of chunks) {
    const bytes = base64Decode(call.input.chunk_base64);
    decoded.set(bytes, offset);
    offset += bytes.length;
  }
  assert.equal(offset, content.length);
  assert.deepEqual(decoded, content);
  assert.equal(calls.at(-1).input.action, "attachment_complete");
  assert.equal(calls.at(-1).input.upload_id, chunks[0].input.upload_id);
});

test("serverless endpoint errors become ApiError", async () => {
  installServerless((name, input, callback) =>
    callback({
      type: "ENDPOINT_ERROR",
      message: "no such assignment",
      parameters: { code: "assignment_not_found", status: 404 },
    }),
  );

  await assert.rejects(api.assignment(3), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, "assignment_not_found");
    assert.equal(error.status, 404);
    assert.equal(error.detail, "no such assignment");
    return true;
  });
});

test("a serverless internal failure is not reported as a network error", async () => {
  installServerless((name, input, callback) =>
    callback({ type: "INTERNAL", message: "boom" }),
  );

  await assert.rejects(
    api.groups(),
    (error) =>
      error instanceof ApiError && error.code === "server_error" && error.status === 500,
  );
});

test("cancel on the serverless path stops the promise from resolving", async () => {
  let pending = null;
  installServerless((name, input, callback) => {
    if (input.action === "cancel") {
      callback(null, { cancelled: true });
      return;
    }
    pending = callback;
  });
  const cancelRef = {};
  const file = new File(["hi"], "a.txt", { type: "text/plain" });

  const promise = api.submit(4, file, null, { cancelRef });
  await new Promise((resolve) => setTimeout(resolve, 0));
  cancelRef.cancel();
  pending(null, { submission: { id: 1 } });

  await assert.rejects(
    promise,
    (error) => error instanceof ApiError && error.code === "cancelled",
  );
});

test("every rest request carries a timeout signal", async () => {
  removeServerless();
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push(options);
    return jsonResponse({ user: { id: 1 } });
  };

  await api.me();

  assert.ok(seen[0].signal, "the request has no signal");
  assert.equal(seen[0].signal.aborted, false);
});

test("a rest request that never answers times out", async () => {
  removeServerless();
  setRequestTimeout(50);
  globalThis.fetch = (url, options) =>
    new Promise((resolve, reject) => {
      options.signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    });

  await assert.rejects(
    api.me(),
    (error) => error instanceof ApiError && error.code === "timeout",
  );
  setRequestTimeout(20000);
});
