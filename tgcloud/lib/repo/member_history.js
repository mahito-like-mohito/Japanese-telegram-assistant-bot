// Membership history grants no access

import { and, deleteRows, eq, execute, insertRow, selectAll, sql } from "../db.js";
import { isoUtc } from "../time.js";

export const LEFT_REASONS = {
  LEFT: "left",
  KICKED: "kicked",
  REMOVED_BY_TEACHER: "removed_by_teacher",
  GROUP_DEACTIVATED: "group_deactivated",
};

export async function openMembership(groupId, userId, role = "member", joinedAt = null) {
  const now = joinedAt ?? isoUtc();
  await insertRow("group_member_history", {
    group_id: groupId,
    user_id: userId,
    role,
    joined_at: now,
    left_at: null,
    left_reason: null,
    created_at: isoUtc(),
  });
  return now;
}

export async function closeMembership(groupId, userId, leftAt = null, reason = null) {
  const at = leftAt ?? isoUtc();
  await execute(
    "UPDATE group_member_history SET left_at = :left_at, left_reason = :left_reason " +
      "WHERE group_id = :group_id AND user_id = :user_id AND left_at IS NULL",
    {
      ":left_at": at,
      ":left_reason": reason,
      ":group_id": groupId,
      ":user_id": userId,
    },
  );
  return at;
}

export async function closeMembershipsOfGroup(groupId, leftAt = null, reason = null) {
  const at = leftAt ?? isoUtc();
  await execute(
    "UPDATE group_member_history SET left_at = :left_at, left_reason = :left_reason " +
      "WHERE group_id = :group_id AND left_at IS NULL",
    { ":left_at": at, ":left_reason": reason, ":group_id": groupId },
  );
  return at;
}

// Only memberships closed by deactivation reopen while voluntary departures stay closed
export async function reopenMemberships(groupId, leftAt) {
  if (!leftAt) return [];
  const rows = await selectAll(sql`
    SELECT * FROM group_member_history
    WHERE ${and(
      eq("group_id", groupId),
      eq("left_at", leftAt),
      eq("left_reason", LEFT_REASONS.GROUP_DEACTIVATED),
    )}
  `);
  if (rows.length === 0) return [];
  await execute(
    "UPDATE group_member_history SET left_at = NULL, left_reason = NULL " +
      "WHERE group_id = :group_id AND left_at = :left_at AND left_reason = :left_reason",
    {
      ":group_id": groupId,
      ":left_at": leftAt,
      ":left_reason": LEFT_REASONS.GROUP_DEACTIVATED,
    },
  );
  return rows;
}

export async function listMemberships(groupId) {
  return await selectAll(
    sql`SELECT * FROM group_member_history WHERE ${eq("group_id", groupId)} ORDER BY id`,
  );
}

export async function deleteMembershipsOfGroup(groupId) {
  return await deleteRows("group_member_history", "group_id = :group_id", { ":group_id": groupId });
}

export async function deleteMembershipsOfUser(userId) {
  return await deleteRows("group_member_history", "user_id = :user_id", { ":user_id": userId });
}
