
import { badRequest, currentUser, forbidden, superadminOf } from "../lib/api.js";
import { DEFAULTS, deleteSetting, loadSettings, setSetting } from "../lib/config.js";
import { execute, selectAll, sql } from "../lib/db.js";
import { listAllGroups } from "../lib/repo/groups.js";
import { ensureBotSetup } from "../lib/bot/commands.js";

const TABLE_NAMES = [
  "users",
  "groups",
  "group_members",
  "group_member_history",
  "audit_log",
  "group_messages",
  "assignments",
  "assignment_hides",
  "submissions",
  "submission_uploads",
  "submission_upload_chunks",
  "reviews",
  "quizzes",
  "reminders",
  "vocab_cards",
  "vocab_reviews",
  "app_settings",
  "bot_states",
];

// Reset removes all test records while preserving only the global admin identity
export const RESET_DATA_TABLES = [
  "submission_upload_chunks",
  "submission_uploads",
  "quizzes",
  "reviews",
  "vocab_reviews",
  "vocab_cards",
  "assignment_hides",
  "reminders",
  "submissions",
  "assignments",
  "group_messages",
  "group_member_history",
  "group_members",
  "audit_log",
  "groups",
  "bot_states",
];

export const RESET_CONFIRMATION = "RESET_ALL_TEST_DATA";

export const PROTECTED_KEYS = new Set([
  ...Object.keys(DEFAULTS),
  "bot_setup_done",
  "audit_prune_day",
  "tick_last_run",
  "retention_day",
]);

const CURSOR_PATTERN = /^sync_cursor_group_(\d+)$/;

export default async function diagnostics(input, ctx) {
  const user = await currentUser(ctx);
  if (!(await superadminOf(user))) {
    forbidden("admin_only", "only a bot admin can use this tool");
  }

  const payload = input && typeof input === "object" ? input : {};
  if (payload.action === "cleanup") {
    return await cleanupSettings(payload);
  }
  if (payload.action === "reset_test_data") {
    return await resetTestData(payload);
  }
  return await report();
}

async function report() {
  const groups = await listAllGroups();
  const rows = [];

  for (const group of groups) {
    rows.push({
      id: group.id,
      chat_id: group.chat_id,
      title: group.title,
      is_active: group.is_active,
      deactivate_reason: group.deactivate_reason ?? null,
      deactivated_at: group.deactivated_at ?? null,
      created_at: group.created_at,
      counts: await countsOf(group.id, group.chat_id),
    });
  }

  return {
    groups: rows,
    totals: await tableTotals(),
    users: await selectAll(sql`
      SELECT id, telegram_id, username, first_name, locale FROM users ORDER BY id
    `),
    // Setting values stay hidden because some keys contain secrets
    setting_keys: await selectAll(sql`SELECT key FROM app_settings ORDER BY key`),
    audit: await selectAll(sql`
      SELECT id, at, action, group_id, source, target_telegram_id, actor_telegram_id
      FROM audit_log ORDER BY id
    `),
  };
}

// Cleanup removes orphan data but never removes live operational settings
export
async function resetTestData(payload = {}) {
  if (payload.confirm !== RESET_CONFIRMATION) {
    badRequest("reset_confirmation_required", `confirm must be ${RESET_CONFIRMATION}`);
  }

  const keepTelegramId = Number(payload.keep_telegram_id);
  if (!Number.isSafeInteger(keepTelegramId) || keepTelegramId <= 0) {
    badRequest("invalid_admin_id", "keep_telegram_id must be a positive integer");
  }

  const settings = await loadSettings();
  const adminIds = (settings.adminIds ?? []).map(Number);
  if (adminIds.length !== 1 || adminIds[0] !== keepTelegramId) {
    forbidden(
      "admin_mismatch",
      "keep_telegram_id must be the only configured global admin",
    );
  }

  const deletedRows = {};
  for (const table of RESET_DATA_TABLES) {
    const rows = await selectAll(sql`SELECT COUNT(*) AS rows FROM ${sql.raw(table)}`);
    deletedRows[table] = Number(rows[0]?.rows ?? 0);
    await execute(`DELETE FROM ${table}`);
  }

  // One minimal account is recreated for the surviving global admin
  const userRows = await selectAll(sql`SELECT COUNT(*) AS rows FROM users`);
  deletedRows.users = Math.max(0, Number(userRows[0]?.rows ?? 0) - 1);
  await execute(
    "DELETE FROM users WHERE telegram_id != :telegram_id",
    { ":telegram_id": keepTelegramId },
  );
  await execute(
    "UPDATE users SET username = NULL, first_name = NULL, locale = NULL, theme = NULL, " +
      "level = NULL, seen_guide = 0, last_vocab_reminder_at = NULL WHERE telegram_id = :telegram_id",
    { ":telegram_id": keepTelegramId },
  );

  const settingRows = await selectAll(sql`SELECT key FROM app_settings ORDER BY key`);
  const removedSettings = [];
  for (const row of settingRows) {
    const key = String(row.key);
    if (key in DEFAULTS) continue;
    await deleteSetting(key);
    removedSettings.push(key);
  }

  // The surviving identity is normalized before it is stored
  await setSetting("admin_ids", String(keepTelegramId));

  // Bot setup is refreshed after the teacher list is cleared
  const setup = await ensureBotSetup({ force: true });

  return {
    ok: true,
    kept_admin_telegram_id: keepTelegramId,
    deleted_rows: deletedRows,
    removed_settings: removedSettings.sort(),
    kept_settings: Object.keys(DEFAULTS).sort(),
    setup: {
      ran: setup.ran,
      menu_set: setup.menu?.set ?? false,
    },
  };
}

async function cleanupSettings(payload = {}) {
  const keys = await settingKeys();
  const groups = await listAllGroups();
  const groupIds = new Set(groups.map((group) => group.id));

  const orphanCursors = [];
  const strays = [];
  for (const key of keys) {
    const match = CURSOR_PATTERN.exec(key);
    if (match) {
      if (!groupIds.has(Number(match[1]))) orphanCursors.push(key);
      continue;
    }
    if (!PROTECTED_KEYS.has(key)) strays.push(key);
  }

  const wanted = new Set();
  if (payload.orphan_cursors !== false) {
    for (const key of orphanCursors) wanted.add(key);
  }
  if (payload.strays !== false) {
    for (const key of strays) wanted.add(key);
  }

  const skipped = [];
  const requested = Array.isArray(payload.remove_keys) ? payload.remove_keys : [];
  for (const raw of requested) {
    const key = String(raw ?? "").trim();
    if (!key) continue;
    if (PROTECTED_KEYS.has(key)) {
      skipped.push(key);
      continue;
    }
    wanted.add(key);
  }

  const removed = [];
  for (const key of wanted) {
    await deleteSetting(key);
    removed.push(key);
  }

  return {
    removed: removed.sort(),
    skipped: [...new Set(skipped)].sort(),
    orphan_cursors: orphanCursors.sort(),
    strays: strays.sort(),
    remaining: await settingKeys(),
  };
}

async function countsOf(groupId, chatId) {
  const row = (await selectAll(sql`
    SELECT
      (SELECT COUNT(*) FROM group_members m WHERE m.group_id = ${groupId}) AS members,
      (SELECT COUNT(*) FROM group_member_history h WHERE h.group_id = ${groupId}) AS history,
      (SELECT COUNT(*) FROM assignments a WHERE a.group_id = ${groupId}) AS assignments,
      (SELECT COUNT(*) FROM submissions s
        JOIN assignments a ON a.id = s.assignment_id WHERE a.group_id = ${groupId}) AS submissions,
      (SELECT COUNT(*) FROM reviews r
        JOIN submissions s ON s.id = r.submission_id
        JOIN assignments a ON a.id = s.assignment_id WHERE a.group_id = ${groupId}) AS reviews,
      (SELECT COUNT(*) FROM quizzes q
        JOIN submissions s ON s.id = q.submission_id
        JOIN assignments a ON a.id = s.assignment_id WHERE a.group_id = ${groupId}) AS quizzes,
      (SELECT COUNT(*) FROM reminders rm WHERE rm.group_id = ${groupId}) AS reminders,
      (SELECT COUNT(*) FROM vocab_cards v
        JOIN assignments a ON a.id = v.assignment_id WHERE a.group_id = ${groupId}) AS vocab,
      (SELECT COUNT(*) FROM group_messages gm WHERE gm.chat_id = ${chatId}) AS messages,
      (SELECT COUNT(*) FROM audit_log al WHERE al.group_id = ${groupId}) AS audit
  `))[0];
  return row ?? {};
}

async function tableTotals() {
  const totals = {};
  for (const name of TABLE_NAMES) {
    const rows = await selectAll(sql`SELECT COUNT(*) AS rows FROM ${sql.raw(name)}`);
    totals[name] = Number(rows[0]?.rows ?? 0);
  }
  return totals;
}

async function settingKeys() {
  const rows = await selectAll(sql`SELECT key FROM app_settings ORDER BY key`);
  return rows.map((row) => String(row.key));
}
