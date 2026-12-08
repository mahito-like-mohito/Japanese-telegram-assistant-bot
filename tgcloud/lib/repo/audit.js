// Audit rows are append only and expire after the configured retention period

import { deleteRows, eq, insertRow, selectAll, sql } from "../db.js";
import { isoUtc } from "../time.js";

export const AUDIT_RETENTION_DAYS = 90;

export const AUDIT_ACTIONS = {
  MEMBER_REMOVED: "member_removed",
  MEMBER_LEFT: "member_left",
  MEMBER_KICKED: "member_kicked",
  ROLE_CHANGED: "role_changed",
  GROUP_DEACTIVATED: "group_deactivated",
  GROUP_REACTIVATED: "group_reactivated",
  GROUP_DELETED: "group_deleted",
};

export async function logAudit({
  action,
  chatId = null,
  groupId = null,
  targetTelegramId = null,
  targetUsername = null,
  actorTelegramId = null,
  actorUsername = null,
  source = "command",
  meta = null,
  at = null,
}) {
  const id = await insertRow("audit_log", {
    at: at ?? isoUtc(),
    chat_id: chatId,
    group_id: groupId,
    action,
    target_telegram_id: targetTelegramId,
    target_username: targetUsername,
    actor_telegram_id: actorTelegramId,
    actor_username: actorUsername,
    source,
    meta: meta === null || meta === undefined ? null : JSON.stringify(meta),
  });
  return id;
}

export async function listAudit({ groupId = null, limit = 50 } = {}) {
  const rows =
    groupId === null || groupId === undefined
      ? await selectAll(sql`SELECT * FROM audit_log ORDER BY id DESC LIMIT ${limit}`)
      : await selectAll(
          sql`SELECT * FROM audit_log WHERE ${eq("group_id", groupId)} ORDER BY id DESC LIMIT ${limit}`,
        );
  return rows;
}

export async function pruneAudit(beforeIso) {
  if (!beforeIso) return 0;
  return await deleteRows("audit_log", "at < :at", { ":at": beforeIso });
}

export async function deleteAuditForGroup(groupId) {
  return await deleteRows("audit_log", "group_id = :group_id", { ":group_id": groupId });
}

export async function deleteAuditForUser(telegramId) {
  return await deleteRows(
    "audit_log",
    "target_telegram_id = :telegram_id OR actor_telegram_id = :telegram_id",
    { ":telegram_id": telegramId },
  );
}
