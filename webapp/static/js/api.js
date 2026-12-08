
import { setOnline } from "./net.js";
import {
  ASSIGNMENT_CHUNK_BYTES,
  ASSIGNMENT_MAX_MB,
  SUBMISSION_CHUNK_BYTES,
  SUBMISSION_MAX_MB,
} from "./upload.js";
import { initData, isTelegram, serverlessBridge } from "./telegram.js";

export class ApiError extends Error {
  constructor(code, status, detail, meta = {}) {
    super(detail || code);
    this.code = code;
    this.status = status;
    this.detail = detail;
    // Raw bridge errors are retained for diagnostics without exposing them to other users
    this.bridgeType = meta.bridgeType ?? null;
    this.rawStatus = Number(meta.status ?? status ?? 0) || 0;
    this.rawMessage = meta.message ?? detail ?? null;
    this.parameters = meta.parameters ?? null;
  }
}

export function authHeader() {
  if (isTelegram) return `tma ${initData()}`;
  return "dev local";
}

const TIMEOUT_MS = 20000;
let requestTimeoutMs = TIMEOUT_MS;

export function setRequestTimeout(ms) {
  const value = Number(ms);
  requestTimeoutMs = value > 0 ? value : TIMEOUT_MS;
}

// External and timeout signals are combined when the browser supports them
function requestSignal(signal) {
  const timeout =
    typeof AbortSignal?.timeout === "function"
      ? AbortSignal.timeout(requestTimeoutMs)
      : null;
  if (!signal) return timeout;
  if (timeout && typeof AbortSignal.any === "function") {
    return AbortSignal.any([signal, timeout]);
  }
  return signal;
}

async function parse(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toApiError(response, data) {
  const error = data?.error ?? {};
  return new ApiError(error.code || "internal_error", response.status, error.detail);
}

async function request(method, path, { body, signal } = {}) {
  const headers = { Authorization: authHeader() };
  let payload;

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: payload,
      signal: requestSignal(signal),
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      if (signal?.aborted) throw new ApiError("cancelled", 0);
      setOnline(false);
      throw new ApiError("timeout", 0);
    }
    setOnline(false);
    throw new ApiError("network", 0);
  }

  setOnline(true);
  const data = await parse(response);
  if (!response.ok) throw toApiError(response, data);
  return data;
}

function upload(path, form, { onProgress, cancelRef } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path);
    xhr.responseType = "text";
    xhr.timeout = 120000; // Large uploads need a long timeout
    xhr.setRequestHeader("Authorization", authHeader());

    if (cancelRef) cancelRef.cancel = () => xhr.abort();
    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress(event.loaded / event.total);
      };
    }

    xhr.onload = () => {
      const data = parseText(xhr.responseText);
      if (xhr.status >= 200 && xhr.status < 300) {
        setOnline(true);
        resolve(data);
      } else {
        reject(toApiError({ status: xhr.status }, data));
      }
    };
    xhr.ontimeout = () => {
      setOnline(false);
      reject(new ApiError("timeout", 0));
    };
    xhr.onerror = () => {
      setOnline(false);
      reject(new ApiError("network", 0));
    };
    xhr.onabort = () => reject(new ApiError("cancelled", 0));
    xhr.send(form);
  });
}

function parseText(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toServerlessError(err) {
  const parameters = err?.parameters ?? {};
  const type = String(err?.type ?? "").trim().toUpperCase();
  const status = Number(err?.status ?? parameters.status ?? 0) || 0;
  const message = String(err?.message ?? "").trim() || null;
  const meta = {
    bridgeType: type || null,
    status,
    message,
    parameters,
  };

  if (type === "ENDPOINT_ERROR") {
    return new ApiError(
      parameters.code || "internal_error",
      Number(parameters.status) || status || 400,
      message,
      meta,
    );
  }
  if (type === "UNAUTHORIZED" || status === 401) {
    return new ApiError("unauthorized", status || 401, message, meta);
  }
  if (type === "RATE_LIMITED" || status === 429) {
    return new ApiError("rate_limited", status || 429, message, meta);
  }
  if (type === "TIMEOUT" || status === 408 || status === 504) {
    return new ApiError("timeout", status || 0, message, meta);
  }
  // Status zero means network failure only when no explicit bridge type exists
  if (type === "NETWORK" || (status === 0 && !type)) {
    return new ApiError("network", 0, message, meta);
  }
  if (type === "NOT_FOUND" || status === 404) {
    return new ApiError("not_found", status || 404, message, meta);
  }
  if (type === "PAYLOAD_TOO_LARGE" || type === "REQUEST_TOO_LARGE" || status === 413) {
    return new ApiError("request_too_large", status || 413, message, meta);
  }
  if (type === "BAD_REQUEST" || status === 400) {
    return new ApiError("bad_request", status || 400, message, meta);
  }
  if (type === "FORBIDDEN" || status === 403) {
    return new ApiError("forbidden", status || 403, message, meta);
  }
  // Server failures reached the host and are not reported as network errors
  if (type === "INTERNAL" || status >= 500) {
    return new ApiError("server_error", status || 500, message, meta);
  }
  return new ApiError("server_error", status || 500, message, meta);
}

// Bridge timeouts prevent pending requests
const DEFAULT_TIMEOUT_MS = 20000;
let timeoutMs = DEFAULT_TIMEOUT_MS;

export function setServerlessTimeout(ms) {
  const value = Number(ms);
  timeoutMs = value > 0 ? value : DEFAULT_TIMEOUT_MS;
}

function serverlessCall(name, input, { cancelRef, timeout } = {}) {
  return new Promise((resolve, reject) => {
    const bridge = serverlessBridge();
    if (!bridge) {
      setOnline(false);
      reject(new ApiError("network", 0));
      return;
    }

    let settled = false;
    let timer = null;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      reject(error);
    };
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(value);
    };

    const wait = Number(timeout) > 0 ? Number(timeout) : timeoutMs;
    timer = setTimeout(() => {
      setOnline(false);
      fail(new ApiError("timeout", 0));
    }, wait);

    if (cancelRef) {
      const previousCancel = cancelRef.cancel;
      cancelRef.cancel = () => {
        if (!settled) fail(new ApiError("cancelled", 0));
        previousCancel?.();
      };
    }

    try {
      const returned = bridge.call(name, input, (err, result) => {
        if (err) {
          const error = toServerlessError(err);
          if (error.code === "network" || error.code === "timeout") setOnline(false);
          else setOnline(true);
          fail(error);
          return;
        }
        setOnline(true);
        finish(result ?? null);
      });
      if (returned && typeof returned.then === "function") {
        returned.then(
          (result) => {
            setOnline(true);
            finish(result ?? null);
          },
          (err) => {
            const error = toServerlessError(err);
            if (error.code === "network" || error.code === "timeout") setOnline(false);
            else setOnline(true);
            fail(error);
          },
        );
      }
    } catch (error) {
      const failure = toServerlessError(error);
      if (failure.code === "network" || failure.code === "timeout") setOnline(false);
      else setOnline(true);
      fail(failure);
    }
  });
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function toBase64(bytes) {
  const parts = [];
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    parts.push(BASE64[first >> 2]);
    parts.push(BASE64[((first & 3) << 4) | ((second ?? 0) >> 4)]);
    parts.push(
      second === undefined ? "=" : BASE64[((second & 15) << 2) | ((third ?? 0) >> 6)],
    );
    parts.push(third === undefined ? "=" : BASE64[third & 63]);
  }
  return parts.join("");
}

async function readBytes(file) {
  if (typeof file.arrayBuffer === "function") {
    return new Uint8Array(await file.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(new ApiError("network", 0));
    reader.readAsArrayBuffer(file);
  });
}

// Chunking keeps Base64 uploads within serverless input limits
const CHUNK_RETRY_CODES = new Set(["server_error", "timeout", "network", "rate_limited"]);
const CHUNK_RETRY_DELAYS_MS = [500, 1500, 4000, 10000];
const DEFAULT_CHUNK_INTERVAL_MS = 1100;
let chunkIntervalMs = DEFAULT_CHUNK_INTERVAL_MS;

// Production paces endpoint calls while tests bypass transport delays
export function setSubmissionChunkIntervalMs(ms) {
  const value = Number(ms);
  chunkIntervalMs = Number.isFinite(value) && value >= 0 ? value : DEFAULT_CHUNK_INTERVAL_MS;
}

function retryableChunkError(error) {
  return error instanceof ApiError && CHUNK_RETRY_CODES.has(error.code);
}

async function waitWithCancellation(ms, isCancelled) {
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  if (isCancelled?.()) throw new ApiError("cancelled", 0);
}

async function uploadChunkWithRetry(
  endpointName,
  input,
  { cancelRef, isCancelled },
) {
  for (let attempt = 0; attempt <= CHUNK_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await serverlessCall(endpointName, input, { cancelRef, timeout: 90000 });
    } catch (error) {
      if (!retryableChunkError(error) || attempt >= CHUNK_RETRY_DELAYS_MS.length) {
        throw error;
      }
      await waitWithCancellation(CHUNK_RETRY_DELAYS_MS[attempt], isCancelled);
    }
  }
  throw new ApiError("server_error", 500);
}

const AI_RETRY_CODES = new Set([
  "ai_file_not_ready",
  "ai_file_upload_failed",
  "ai_summary_failed",
  "caption_update_failed",
  "server_error",
  "timeout",
  "network",
  "rate_limited",
]);
const AI_RETRY_DELAYS_MS = [1000, 3000, 7000];

async function callIdempotentAiStage(action, input, { cancelRef, isCancelled }) {
  for (let attempt = 0; attempt <= AI_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await serverlessCall("submit", input, { cancelRef, timeout: 90000 });
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        !AI_RETRY_CODES.has(error.code) ||
        attempt >= AI_RETRY_DELAYS_MS.length
      ) {
        throw error;
      }
      await waitWithCancellation(AI_RETRY_DELAYS_MS[attempt], isCancelled);
    }
  }
  throw new ApiError("ai_summary_failed", 503);
}

function aiTotalChunks(value) {
  const raw =
    value?.total_chunks ??
    value?.totalChunks ??
    value?.metadata?.total_chunks ??
    value?.upload?.total_chunks;
  const total = Number(raw);
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

function aiNextChunkIndex(value, fallback = null) {
  const raw =
    value?.next_chunk_index ??
    value?.nextChunkIndex ??
    value?.metadata?.next_chunk_index ??
    value?.upload?.next_chunk_index;
  if (raw === undefined || raw === null) return fallback;
  const index = Number(raw);
  return Number.isSafeInteger(index) && index >= 0 ? index : fallback;
}

// Large file AI work uses short idempotent calls after homework acceptance
async function prepareDeferredAi(assignmentId, uploadId, { onProgress, cancelRef } = {}) {
  const base = {
    assignment_id: Number(assignmentId),
    upload_id: uploadId,
  };
  let cancelled = false;
  const previousCancel = cancelRef?.cancel;
  if (cancelRef) {
    cancelRef.cancel = () => {
      cancelled = true;
      previousCancel?.();
    };
  }
  const isCancelled = () => cancelled;

  onProgress?.(0.88);
  const started = await callIdempotentAiStage(
    "ai_start",
    { action: "ai_start", ...base },
    { cancelRef, isCancelled },
  );

  // Compatible backends can report stored chunk totals at different stages
  let totalChunks = aiTotalChunks(started);
  let nextChunk = aiNextChunkIndex(started, 0);
  if (totalChunks === null) {
    const firstChunk = await callIdempotentAiStage(
      "ai_chunk",
      { action: "ai_chunk", ...base, chunk_index: nextChunk },
      { cancelRef, isCancelled },
    );
    totalChunks = aiTotalChunks(firstChunk);
    nextChunk = aiNextChunkIndex(firstChunk, nextChunk + 1);
  }
  if (totalChunks === null || nextChunk > totalChunks) {
    throw new ApiError("ai_summary_failed", 503);
  }

  for (let index = nextChunk; index < totalChunks; index += 1) {
    const chunk = await callIdempotentAiStage(
      "ai_chunk",
      { action: "ai_chunk", ...base, chunk_index: index },
      { cancelRef, isCancelled },
    );
    const reportedTotal = aiTotalChunks(chunk);
    if (reportedTotal !== null && reportedTotal !== totalChunks) {
      throw new ApiError("ai_summary_failed", 503);
    }
    const reportedNext = aiNextChunkIndex(chunk, index + 1);
    if (reportedNext !== index + 1) {
      throw new ApiError("ai_summary_failed", 503);
    }
    onProgress?.(0.88 + (0.04 * (index + 1)) / totalChunks);
  }

  onProgress?.(0.92);
  const generated = await callIdempotentAiStage(
    "ai_generate",
    { action: "ai_generate", ...base },
    { cancelRef, isCancelled },
  );
  if (!generated?.ai?.summary) {
    throw new ApiError("ai_summary_failed", 503);
  }

  onProgress?.(0.97);
  try {
    await callIdempotentAiStage(
      "ai_finalize",
      { action: "ai_finalize", ...base },
      { cancelRef, isCancelled },
    );
  } catch (error) {
    // Replacement errors clear stale summaries while other failures remain retryable
    if (error?.code === "submission_replaced") throw error;
    console.warn("could not finalize the large-file AI summary", error);
  }
  onProgress?.(1);
  return generated.ai;
}

async function recordUploadDiagnostic({
  assignmentId,
  uploadId,
  file,
  totalChunks,
  chunkIndex,
  error,
}) {
  try {
    await serverlessCall(
      "submit",
      {
        action: "diagnostic",
        assignment_id: Number(assignmentId),
        upload_id: uploadId,
        file_size: Number(file?.size ?? 0),
        total_chunks: Number(totalChunks ?? 0),
        chunk_index: Number(chunkIndex ?? -1),
        filename: file?.name || "submission",
        mime_type: file?.type || "application/octet-stream",
        error_type: error?.bridgeType || error?.code || "unknown",
        error_code: error?.code || "unknown",
        error_status: Number(error?.rawStatus ?? error?.status ?? 0) || 0,
        error_message: String(error?.rawMessage ?? error?.detail ?? error?.message ?? "").slice(0, 600),
        error_parameters: JSON.stringify(error?.parameters ?? {}).slice(0, 600),
      },
      { timeout: 10000 },
    );
  } catch {
    // Diagnostic failures never hide the original upload error
  }
}

async function acknowledgeAcceptedUpload(assignmentId, uploadId) {
  try {
    await serverlessCall(
      "submit",
      {
        action: "ack",
        assignment_id: Number(assignmentId),
        upload_id: uploadId,
      },
      { timeout: 10000 },
    );
  } catch {
    // Accepted submissions survive unacknowledged cleanup until retention expires
  }
}

async function recoverAcceptedUpload(assignmentId, uploadId) {
  // Status reads recover lost completion responses without repeating Telegram delivery
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const status = await serverlessCall(
        "submit",
        {
          action: "status",
          assignment_id: Number(assignmentId),
          upload_id: uploadId,
        },
        { timeout: 10000 },
      );
      if (status?.result?.submission) return status.result;
    } catch (error) {
      if (error?.code === "not_found" || error?.code === "upload_not_found") return null;
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 750));
  }
  return null;
}

const DEFERRED_AI_MIN_BYTES = 1024 * 1024;

function preserveDeferredAiContract(result, file) {
  if (!result) return result;
  if (
    Number(file?.size ?? 0) > DEFERRED_AI_MIN_BYTES &&
    !result?.ai?.available &&
    !result?.ai?.pending
  ) {
    result.ai = { ...(result.ai ?? {}), pending: true };
  }
  return result;
}

async function submitServerless(assignmentId, file, note, { onProgress, cancelRef } = {}) {
  if (Number(file?.size ?? 0) > SUBMISSION_MAX_MB * 1024 * 1024) {
    throw new ApiError("file_too_large", 413);
  }

  const bytes = await readBytes(file);
  if (bytes.length === 0) throw new ApiError("empty_file", 400);
  const totalChunks = Math.max(1, Math.ceil(bytes.length / SUBMISSION_CHUNK_BYTES));
  const uploadId = createUploadId();
  let cancelled = false;
  let accepted = false;
  let acceptedResult = null;
  let currentChunk = -1;
  let completeStarted = false;
  const previousCancel = cancelRef?.cancel;
  if (cancelRef) {
    cancelRef.cancel = () => {
      // Completion is allowed to finish once delivery may have started
      if (!completeStarted) cancelled = true;
      previousCancel?.();
    };
  }
  const isCancelled = () => cancelled;

  onProgress?.(0);
  try {
    for (let index = 0; index < totalChunks; index += 1) {
      if (index > 0) await waitWithCancellation(chunkIntervalMs, isCancelled);
      currentChunk = index;
      const start = index * SUBMISSION_CHUNK_BYTES;
      const chunk = bytes.subarray(start, Math.min(bytes.length, start + SUBMISSION_CHUNK_BYTES));
      await uploadChunkWithRetry(
        "submit",
        {
          action: "chunk",
          assignment_id: Number(assignmentId),
          upload_id: uploadId,
          chunk_index: index,
          total_chunks: totalChunks,
          file_size: bytes.length,
          chunk_size: SUBMISSION_CHUNK_BYTES,
          filename: file.name || "submission",
          mime_type: file.type || "application/octet-stream",
          chunk_base64: toBase64(chunk),
        },
        { cancelRef, isCancelled },
      );
      if (cancelled) throw new ApiError("cancelled", 0);
      onProgress?.(((index + 1) / totalChunks) * 0.85);
    }

    completeStarted = true;
    let result = await serverlessCall(
      "submit",
      {
        action: "complete",
        assignment_id: Number(assignmentId),
        upload_id: uploadId,
        note: note ?? "",
      },
      { timeout: 90000 },
    );
    if (cancelled) throw new ApiError("cancelled", 0);
    accepted = true;
    result = preserveDeferredAiContract(result, file);
    acceptedResult = result;

    if (result?.ai?.pending && result?.upload_id) {
      try {
        result.ai = await prepareDeferredAi(assignmentId, result.upload_id, {
          onProgress,
          cancelRef,
        });
      } catch (error) {
        error.acceptedResult = acceptedResult;
        throw error;
      }
    } else {
      if (result?.upload_id) await acknowledgeAcceptedUpload(assignmentId, result.upload_id);
      onProgress?.(1);
    }
    return result;
  } catch (error) {
    // Cancellation stops optional AI work but still returns accepted homework
    if (accepted || acceptedResult?.submission?.id) {
      error.acceptedResult = acceptedResult;
      throw error;
    }
    if (error?.code === "cancelled" || cancelled) {
      void serverlessCall(
        "submit",
        {
          action: "cancel",
          assignment_id: Number(assignmentId),
          upload_id: uploadId,
        },
        { timeout: 10000 },
      ).catch(() => {});
      throw new ApiError("cancelled", 0);
    }

    // Upload state is checked before retrying a lost completion response
    if (completeStarted && !accepted) {
      const recovered = await recoverAcceptedUpload(assignmentId, uploadId);
      if (recovered) {
        accepted = true;
        preserveDeferredAiContract(recovered, file);
        acceptedResult = recovered;
        if (recovered?.ai?.pending && recovered?.upload_id) {
          try {
            recovered.ai = await prepareDeferredAi(assignmentId, recovered.upload_id, {
              onProgress,
              cancelRef,
            });
          } catch (aiError) {
            aiError.acceptedResult = recovered;
            throw aiError;
          }
        } else {
          if (recovered?.upload_id) {
            await acknowledgeAcceptedUpload(assignmentId, recovered.upload_id);
          }
          onProgress?.(1);
        }
        return recovered;
      }
    }

    await recordUploadDiagnostic({
      assignmentId,
      uploadId,
      file,
      totalChunks,
      chunkIndex: currentChunk,
      error,
    });
    if (acceptedResult) error.acceptedResult = acceptedResult;
    // Received chunks and raw diagnostics make transport retries safe
    throw error;
  }
}

function createUploadId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `upload_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

async function createAssignmentServerless(
  fields,
  file,
  { onProgress, cancelRef } = {},
) {
  onProgress?.(0);
  // Attachments always use chunks and never send the legacy whole file field
  const assignmentFields = Object.fromEntries(
    Object.entries(fields ?? {}).filter(([key]) => !key.endsWith("_base64")),
  );

  let cancelled = false;
  const previousCancel = cancelRef?.cancel;
  if (cancelRef) {
    cancelRef.cancel = () => {
      cancelled = true;
      previousCancel?.();
    };
  }
  const isCancelled = () => cancelled;

  if (!file) {
    const result = await serverlessCall(
      "createAssignment",
      assignmentFields,
      { cancelRef, timeout: 90000 },
    );
    if (cancelled) throw new ApiError("cancelled", 0);
    onProgress?.(1);
    return result;
  }

  if (Number(file?.size ?? 0) > ASSIGNMENT_MAX_MB * 1024 * 1024) {
    throw new ApiError("file_too_large", 413);
  }
  const bytes = await readBytes(file);
  if (bytes.length === 0) throw new ApiError("empty_file", 400);
  if (bytes.length > ASSIGNMENT_MAX_MB * 1024 * 1024) {
    throw new ApiError("file_too_large", 413);
  }

  const totalChunks = Math.max(1, Math.ceil(bytes.length / ASSIGNMENT_CHUNK_BYTES));
  const uploadId = createUploadId();
  const filename = file.name || "attachment";
  const mimeType = file.type || "application/octet-stream";

  for (let index = 0; index < totalChunks; index += 1) {
    if (index > 0) await waitWithCancellation(chunkIntervalMs, isCancelled);
    if (cancelled) throw new ApiError("cancelled", 0);
    const start = index * ASSIGNMENT_CHUNK_BYTES;
    const chunk = bytes.subarray(
      start,
      Math.min(bytes.length, start + ASSIGNMENT_CHUNK_BYTES),
    );
    await uploadChunkWithRetry(
      "createAssignment",
      {
        ...assignmentFields,
        action: "attachment_chunk",
        upload_id: uploadId,
        chunk_index: index,
        total_chunks: totalChunks,
        file_size: bytes.length,
        chunk_size: ASSIGNMENT_CHUNK_BYTES,
        filename,
        mime_type: mimeType,
        chunk_base64: toBase64(chunk),
      },
      { cancelRef, isCancelled },
    );
    if (cancelled) throw new ApiError("cancelled", 0);
    onProgress?.(((index + 1) / totalChunks) * 0.9);
  }

  const result = await serverlessCall(
    "createAssignment",
    { action: "attachment_complete", upload_id: uploadId },
    { cancelRef, timeout: 90000 },
  );
  if (cancelled) throw new ApiError("cancelled", 0);
  onProgress?.(1);
  return result;
}

function pick(source, keys) {
  const result = {};
  for (const key of keys) {
    const value = source?.[key];
    if (value === undefined || value === null || value === "") continue;
    result[key] = value;
  }
  return result;
}

function endpoint(name, input, rest, { timeout } = {}) {
  return serverlessBridge() ? serverlessCall(name, input, { timeout }) : rest();
}

export const api = {
  me: () => endpoint("me", {}, () => request("GET", "/api/me")),
  assignments: (history = false) =>
    endpoint("assignments", { history: Boolean(history) }, () =>
      request("GET", `/api/assignments${history ? "?history=1" : ""}`),
    ),
  assignment: (id) =>
    endpoint("assignment", { id: Number(id) }, () =>
      request("GET", `/api/assignments/${id}`),
    ),
  groups: () => endpoint("groups", {}, () => request("GET", "/api/groups")),

  report: ({ days = 30, groupId = null } = {}) =>
    endpoint("report", { days: Number(days), group_id: groupId ? Number(groupId) : null }, () => {
      const search = new URLSearchParams();
      search.set("days", String(Number(days)));
      if (groupId) search.set("group_id", String(Number(groupId)));
      return request("GET", `/api/report?${search}`);
    }),

  submit: (assignmentId, file, note, { onProgress, cancelRef } = {}) => {
    if (!serverlessBridge()) {
      const form = new FormData();
      form.append("file", file, file.name);
      if (note) form.append("note", note);
      return upload(`/api/assignments/${assignmentId}/submit`, form, {
        onProgress,
        cancelRef,
      });
    }
    return submitServerless(assignmentId, file, note, { onProgress, cancelRef });
  },

  // Interrupted AI stages resume through idempotent backend actions
  resumeSubmissionAi: (assignmentId, uploadId, { onProgress, cancelRef } = {}) =>
    prepareDeferredAi(assignmentId, uploadId, { onProgress, cancelRef }),

  createAssignment: (fields, file, { onProgress, cancelRef } = {}) => {
    if (!serverlessBridge()) {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) {
        if (value !== null && value !== undefined && value !== "") form.append(key, value);
      }
      if (file) form.append("file", file, file.name);
      return upload("/api/assignments", form, { onProgress, cancelRef });
    }
    return createAssignmentServerless(fields, file, { onProgress, cancelRef });
  },

  exam: (submissionId) =>
    endpoint("exam", { submission_id: Number(submissionId) }, () =>
      request("GET", `/api/submissions/${submissionId}/exam`),
    ),
  startExam: (submissionId, count, level, locale = "fa") =>
    endpoint(
      "startExam",
      { submission_id: Number(submissionId), count, level, locale },
      () =>
        request("POST", `/api/submissions/${submissionId}/exam`, {
          body: { count, level, locale },
        }),
      { timeout: 90000 },
    ),
  answer: (submissionId, orderIndex, answer) =>
    endpoint(
      "answer",
      { submission_id: Number(submissionId), order_index: orderIndex, answer },
      () =>
        request("POST", `/api/submissions/${submissionId}/exam/answer`, {
          body: { order_index: orderIndex, answer },
        }),
    ),
  skipExam: (submissionId) =>
    endpoint("skipExam", { submission_id: Number(submissionId) }, () =>
      request("POST", `/api/submissions/${submissionId}/exam/skip`),
    ),
  revise: (submissionId) =>
    endpoint("revise", { submission_id: Number(submissionId) }, () =>
      request("POST", `/api/submissions/${submissionId}/revise`),
    ),

  reviewQueue: (groupId = null, { summaryOnly = false } = {}) => {
    const id = Number(groupId);
    const hasGroup = Number.isInteger(id) && id > 0;
    const input = {
      ...(hasGroup ? { group_id: id } : {}),
      ...(summaryOnly ? { summary_only: true } : {}),
    };
    return endpoint("reviewQueue", input, () => {
      const search = new URLSearchParams();
      if (hasGroup) search.set("group_id", String(id));
      if (summaryOnly) search.set("summary_only", "1");
      const suffix = search.size ? `?${search}` : "";
      return request("GET", `/api/review${suffix}`);
    });
  },
  decide: (submissionId, action, note) =>
    endpoint(
      "decide",
      { submission_id: Number(submissionId), action, note },
      () => request("POST", `/api/review/${submissionId}`, { body: { action, note } }),
    ),

  deleteScope: () =>
    endpoint("deleteScope", {}, () => request("GET", "/api/deletions")),
  runDelete: (assignmentIds) =>
    endpoint(
      "runDelete",
      {
        assignment_ids: (assignmentIds ?? []).map((id) => Number(id)),
      },
      () =>
        request("POST", "/api/deletions", {
          body: { assignment_ids: assignmentIds },
        }),
    ),

  preferences: (prefs) =>
    endpoint("preferences", pick(prefs, ["locale", "theme"]), () =>
      request("PUT", "/api/preferences", { body: prefs }),
    ),

  vocab: (params = {}) =>
    endpoint("vocab", pick(params, ["q", "limit", "offset"]), () => {
      const search = new URLSearchParams();
      if (params.q) search.set("q", params.q);
      if (params.limit) search.set("limit", String(params.limit));
      if (params.offset) search.set("offset", String(params.offset));
      const suffix = search.size ? `?${search}` : "";
      return request("GET", `/api/vocab${suffix}`);
    }),
  vocabDue: (limit) =>
    endpoint("vocabDue", pick({ limit }, ["limit"]), () =>
      request("GET", `/api/vocab/due${limit ? `?limit=${limit}` : ""}`),
    ),
  vocabStats: () => endpoint("vocabStats", {}, () => request("GET", "/api/vocab/stats")),
  vocabCreate: (fields) =>
    endpoint("vocabCreate", { ...fields }, () =>
      request("POST", "/api/vocab", { body: fields }),
    ),
  vocabReview: (cardId, grade) =>
    endpoint("vocabReview", { card_id: Number(cardId), grade }, () =>
      request("POST", `/api/vocab/${cardId}/review`, { body: { grade } }),
    ),
  vocabDelete: (cardId) =>
    endpoint("vocabDelete", { card_id: Number(cardId) }, () =>
      request("DELETE", `/api/vocab/${cardId}`),
    ),

  // Telegram handles document viewing because the Mini App cannot preview these files
  sendFile: (kind, id) =>
    endpoint("sendFile", { kind, id: Number(id) }, () =>
      request("POST", `/api/files/${kind}/${id}/send`, { body: {} }),
    ),
};
