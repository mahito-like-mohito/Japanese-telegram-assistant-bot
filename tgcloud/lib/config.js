// Serverless settings live in the database because environment files are unavailable

import { selectAll, sql, eq, execute } from "./db.js";

export const DEFAULTS = {
  admin_ids: "",
  timezone: "Asia/Tehran",
  gemini_api_key: "",
  // Structured file analysis must stay within the serverless invocation limit
  gemini_model: "gemini-3.5-flash-lite",
  auto_approve_threshold: "0.8",
  ai_timeout_seconds: "8",
  ai_max_retries: "3",
  vocab_auto_extract: "true",
  default_locale: "fa",
  webapp_url: "",
};

let cache = null;

export async function loadSettings() {
  if (cache) return cache;
  const rows = await selectAll(sql`SELECT key, value FROM app_settings`);
  const values = { ...DEFAULTS };
  for (const row of rows) {
    if (row.key in values && row.value !== null && row.value !== undefined) {
      values[row.key] = String(row.value);
    }
  }
  cache = {
    ...values,
    adminIds: parseAdminIds(values.admin_ids),
    autoApproveThreshold: Number(values.auto_approve_threshold),
    vocabAutoExtract: values.vocab_auto_extract === "true",
  };
  return cache;
}

export function resetSettingsCache() {
  cache = null;
}

export function parseAdminIds(csv) {
  if (!csv) return [];
  return csv
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^-?\d+$/.test(part))
    .map((part) => Number(part));
}

export async function setSetting(key, value) {
  await execute(
    "INSERT INTO app_settings (key, value) VALUES (:key, :value) " +
      "ON CONFLICT(key) DO UPDATE SET value = :value",
    { ":key": key, ":value": value === null || value === undefined ? null : String(value) },
  );
  resetSettingsCache();
}

export async function getSetting(key) {
  const row = await selectAll(sql`SELECT value FROM app_settings WHERE ${eq("key", key)}`);
  return row.length > 0 ? row[0].value : null;
}

export async function deleteSetting(key) {
  const result = await execute("DELETE FROM app_settings WHERE key = :key", { ":key": key });
  resetSettingsCache();
  return result?.rowsAffected ?? 0;
}

// Each group cursor is stored with its settings and removed with the group

export function syncCursorKey(groupId) {
  return `sync_cursor_group_${groupId}`;
}

export async function readSyncCursor(groupId) {
  return Number((await getSetting(syncCursorKey(groupId))) ?? 0);
}

export async function writeSyncCursor(groupId, memberId) {
  await setSetting(syncCursorKey(groupId), String(memberId));
}

export async function clearSyncCursor(groupId) {
  return await deleteSetting(syncCursorKey(groupId));
}
