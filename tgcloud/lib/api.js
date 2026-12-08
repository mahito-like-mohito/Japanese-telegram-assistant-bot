
import { EndpointError } from "sdk";

import {
  getActiveAssignmentsForUser,
  getAssignment,
  getPastAssignmentsForUser,
} from "./repo/assignments.js";
import { getGroup, listAdminGroupsForUser } from "./repo/groups.js";
import { quizAnswerStats } from "./repo/quizzes.js";
import { getSubmission, getSubmissionStatusesOfUser } from "./repo/submissions.js";
import { utcnow } from "./services/assignments.js";
import { isSuperadmin } from "./services/deletion.js";
import { APPROVED, IN_REVIEW } from "./services/submission_status.js";
import { getOrCreateUser } from "./users.js";

// Student files arrive in chunks because a complete Base64 upload exceeds the endpoint input limit
export const MAX_ASSIGNMENT_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_SUBMISSION_BYTES = 5 * 1024 * 1024;
// Large files use separate AI stages to stay within the serverless invocation limit
export const DEFERRED_AI_MIN_BYTES = 1024 * 1024;

// Older cached clients can finish uploads with the legacy chunk size
export const SUBMISSION_CHUNK_BYTES = 320 * 1024;
export const LEGACY_UPLOAD_CHUNK_BYTES = 480 * 1024;
export const ALLOWED_UPLOAD_CHUNK_BYTES = new Set([
  SUBMISSION_CHUNK_BYTES,
  LEGACY_UPLOAD_CHUNK_BYTES,
]);

export const MAX_TITLE_LENGTH = 255;
export const MAX_DESCRIPTION_LENGTH = 2000;


function raise(code, status, detail) {
  throw new EndpointError(detail ?? code, { code, status });
}

export function unauthorized(code = "unauthorized", detail = null) {
  raise(code, 401, detail);
}

export function forbidden(code = "forbidden", detail = null) {
  raise(code, 403, detail);
}

export function notFound(code = "not_found", detail = null) {
  raise(code, 404, detail);
}

export function badRequest(code = "bad_request", detail = null) {
  raise(code, 400, detail);
}

export function conflict(code = "conflict", detail = null) {
  raise(code, 409, detail);
}

export function tooLarge(code = "file_too_large", detail = null) {
  raise(code, 413, detail);
}

export function unavailable(code = "unavailable", detail = null) {
  raise(code, 503, detail);
}


// The platform verifies init data before the local user is loaded
export async function currentUser(ctx) {
  const telegramUser = ctx?.initData?.user;
  if (!telegramUser || !telegramUser.id) {
    unauthorized("unauthorized", "telegram user is missing in init data");
  }
  return await getOrCreateUser(
    Number(telegramUser.id),
    telegramUser.username ?? null,
    telegramUser.first_name ?? null,
  );
}

export async function superadminOf(user) {
  return await isSuperadmin(Number(user.telegram_id));
}

export async function adminGroupIds(user) {
  const groups = await listAdminGroupsForUser(user.id, await superadminOf(user));
  return groups.map((group) => group.id);
}

export async function roleFlags(user) {
  const superadmin = await superadminOf(user);
  const groups = await listAdminGroupsForUser(user.id, superadmin);
  return { superadmin, teacher: groups.length > 0, groupIds: groups.map((group) => group.id) };
}

export async function requireTeacher(user) {
  const ids = await adminGroupIds(user);
  if (ids.length === 0) {
    forbidden("teacher_only", "this action requires a teacher role");
  }
  return ids;
}

export async function loadGroup(groupId) {
  const group = await getGroup(groupId);
  if (!group) {
    notFound("group_not_found");
  }
  return group;
}


// Missing assignments return not found so membership in another group is never exposed
export async function visibleAssignment(userId, assignmentId) {
  const now = utcnow();
  const active = await getActiveAssignmentsForUser(userId, now);
  let found = active.find((item) => item.id === assignmentId) ?? null;
  if (!found) {
    const past = await getPastAssignmentsForUser(userId, now);
    found = past.find((item) => item.id === assignmentId) ?? null;
  }
  if (!found) {
    notFound("assignment_not_found");
  }
  return found;
}

// Hidden or inactive assignments return not found so file and quiz access cannot bypass membership
export async function ownSubmission(userId, submissionId) {
  const submission = await getSubmission(submissionId);
  if (!submission || submission.user_id !== userId) {
    notFound("submission_not_found");
  }
  await visibleAssignment(userId, submission.assignment_id);
  return submission;
}

export async function timezoneForSubmission(submission, fallback) {
  const assignment = await getAssignment(submission.assignment_id);
  if (!assignment) return fallback;
  const group = await getGroup(assignment.group_id);
  return group ? group.timezone : fallback;
}

export async function progressOf(userId) {
  const statuses = await getSubmissionStatusesOfUser(userId);
  const onTime = statuses.filter((status) => status === APPROVED || status === IN_REVIEW).length;
  const quiz = await quizAnswerStats(userId);
  return {
    on_time: onTime,
    total: statuses.length,
    answered: quiz.answered,
    correct: quiz.correct,
  };
}


function payloadOf(input) {
  return input && typeof input === "object" ? input : {};
}

export function fieldInt(input, name, required = true) {
  const payload = payloadOf(input);
  const value = payload[name];
  if (value === null || value === undefined) {
    if (required) badRequest("missing_field", `${name} is required`);
    return null;
  }
  if (typeof value === "boolean" || !Number.isInteger(value)) {
    badRequest("invalid_field", `${name} must be an integer`);
  }
  return value;
}

export function fieldStr(input, name, required = true, maxLength = null) {
  const payload = payloadOf(input);
  const value = payload[name];
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
    if (required) badRequest("missing_field", `${name} is required`);
    return null;
  }
  if (typeof value !== "string") {
    badRequest("invalid_field", `${name} must be a string`);
  }
  const text = value.trim();
  if (maxLength !== null && maxLength !== undefined && text.length > maxLength) {
    badRequest("field_too_long", `${name} must be at most ${maxLength} characters`);
  }
  return text;
}

export function fieldIntList(input, name) {
  const payload = payloadOf(input);
  const value = payload[name];
  if (!Array.isArray(value)) {
    badRequest("invalid_field", `${name} must be an array of integers`);
  }
  const result = [];
  for (const item of value) {
    if (typeof item === "boolean" || !Number.isInteger(item)) {
      badRequest("invalid_field", `${name} must contain only integers`);
    }
    result.push(item);
  }
  return result;
}

export function flag(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    return ["1", "true", "yes"].includes(value.trim().toLowerCase());
  }
  return false;
}

export function intParam(value, fallback, { min = null, max = null, code = "invalid_pagination" } = {}) {
  if (value === null || value === undefined || value === "") return fallback;
  let parsed = value;
  if (typeof parsed === "string") {
    if (!/^-?\d+$/.test(parsed.trim())) badRequest(code, "limit/offset must be integers");
    parsed = Number(parsed.trim());
  }
  if (typeof parsed === "boolean" || !Number.isInteger(parsed)) {
    badRequest(code, "limit/offset must be integers");
  }
  if (min !== null && parsed < min) parsed = min;
  if (max !== null && parsed > max) parsed = max;
  return parsed;
}
