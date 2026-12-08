
import { deleteRows, eq, insertRow, selectAll, selectOne, sql, updateRow } from "../db.js";
import { isoUtc } from "../time.js";
import { clearSyncCursor } from "../config.js";
import { deleteAssignments } from "./assignments.js";
import { deleteAuditForGroup } from "./audit.js";
import { deleteMembershipsOfGroup, LEFT_REASONS } from "./member_history.js";
import { removeMembersOfGroup, restoreMembersOfGroup } from "./members.js";
import { cancelPendingReminders } from "./reminders.js";
import { toBool } from "../_shared.js";

function normalizeGroup(row) {
  if (!row) return null;
  return { ...row, is_active: toBool(row.is_active) };
}

export async function getOrCreateGroup(chatId, title = null, timezone = "Asia/Tehran") {
  const existing = await getGroupByChatId(chatId);
  if (existing) return await applyTitle(existing, title);
  const now = isoUtc();
  try {
    const id = await insertRow("groups", {
      chat_id: chatId,
      title: title ?? null,
      timezone: timezone ?? "Asia/Tehran",
      is_active: 1,
      created_at: now,
      updated_at: now,
    });
    return normalizeGroup(await getGroup(id));
  } catch (error) {
    const raced = await getGroupByChatId(chatId);
    if (!raced) throw error;
    return await applyTitle(raced, title);
  }
}

export async function getGroupByChatId(chatId) {
  const row = await selectOne(sql`SELECT * FROM groups WHERE ${eq("chat_id", chatId)} LIMIT 1`);
  return normalizeGroup(row);
}

export async function getGroup(groupId) {
  const row = await selectOne(sql`SELECT * FROM groups WHERE ${eq("id", groupId)} LIMIT 1`);
  return normalizeGroup(row);
}

export async function listActiveGroups() {
  const rows = await selectAll(sql`SELECT * FROM groups WHERE ${eq("is_active", 1)} ORDER BY id`);
  return rows.map(normalizeGroup);
}

export async function listAllGroups() {
  const rows = await selectAll(sql`SELECT * FROM groups ORDER BY id`);
  return rows.map(normalizeGroup);
}

// Dead groups stay visible to their former teachers until their records are purged
export async function listGoneGroups(userId, isSuperadmin = false) {
  if (isSuperadmin) {
    const rows = await selectAll(sql`
      SELECT * FROM groups
      WHERE is_active = 0 AND deactivate_reason = ${"group_gone"}
      ORDER BY id
    `);
    return rows.map(normalizeGroup);
  }

  const rows = await selectAll(sql`
    SELECT g.* FROM groups g
    JOIN group_member_history h ON h.group_id = g.id
    WHERE g.is_active = 0 AND g.deactivate_reason = ${"group_gone"}
      AND h.user_id = ${userId} AND h.role IN (${"admin"}, ${"owner"})
    GROUP BY g.id
    ORDER BY g.id
  `);
  return rows.map(normalizeGroup);
}

export async function listAdminGroupsForUser(userId, isSuperadmin = false) {
  if (isSuperadmin) return await listActiveGroups();
  const rows = await selectAll(sql`
    SELECT g.* FROM groups g
    JOIN group_members m ON m.group_id = g.id
    WHERE m.user_id = ${userId} AND m.role IN (${"admin"}, ${"owner"}) AND g.is_active = 1
    ORDER BY g.id
  `);
  return rows.map(normalizeGroup);
}

export async function deleteGroup(groupId) {
  const group = await getGroup(groupId);
  if (!group) return false;
  const assignments = await selectAll(sql`SELECT id FROM assignments WHERE ${eq("group_id", groupId)}`);
  if (assignments.length > 0) await deleteAssignments(assignments.map((row) => row.id));
  await deleteRows("reminders", "group_id = :group_id", { ":group_id": groupId });
  await deleteRows("group_members", "group_id = :group_id", { ":group_id": groupId });
  await deleteMembershipsOfGroup(groupId);
  await deleteAuditForGroup(groupId);
  await deleteRows("group_messages", "chat_id = :chat_id", { ":chat_id": group.chat_id });
  await clearSyncCursor(groupId);
  await deleteRows("groups", "id = :id", { ":id": groupId });
  return true;
}

// Deactivation revokes access and cancels reminders while deletion erases all group records
// Only members removed by deactivation return when the group is set up again
export async function deactivateGroup(groupId, { reason = null, at = null } = {}) {
  const group = await getGroup(groupId);
  if (!group) return { ok: false, reason: "not_found", group: null };
  if (!group.is_active) return { ok: false, reason: "already_inactive", group };

  const when = at ?? isoUtc();
  await updateRow(
    "groups",
    {
      is_active: 0,
      deactivated_at: when,
      deactivate_reason: reason,
      updated_at: when,
    },
    "id = :id",
    { ":id": groupId },
  );

  const removed = await removeMembersOfGroup(groupId, {
    reason: LEFT_REASONS.GROUP_DEACTIVATED,
    at: when,
  });
  const cancelled = await cancelPendingReminders(groupId);

  return {
    ok: true,
    group: await getGroup(groupId),
    members: removed.members,
    removed: removed.removed,
    cancelled,
    at: when,
  };
}

export async function reactivateGroup(groupId, at = null) {
  const group = await getGroup(groupId);
  if (!group) return { ok: false, reason: "not_found", group: null };
  if (group.is_active) return { ok: false, reason: "already_active", group };

  const when = at ?? isoUtc();
  await updateRow(
    "groups",
    {
      is_active: 1,
      deactivated_at: null,
      deactivate_reason: null,
      updated_at: when,
    },
    "id = :id",
    { ":id": groupId },
  );

  const restored = await restoreMembersOfGroup(groupId, group.deactivated_at);
  return { ok: true, group: await getGroup(groupId), restored: restored.length, at: when };
}

async function applyTitle(group, title) {
  if (!title || group.title === title) return group;
  await updateRow("groups", { title, updated_at: isoUtc() }, "id = :id", { ":id": group.id });
  return normalizeGroup(await getGroup(group.id));
}
