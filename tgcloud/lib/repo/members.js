
import { and, deleteRows, eq, inArray, insertRow, selectAll, selectOne, sql, updateRow } from "../db.js";
import { isoUtc } from "../time.js";
import {
  closeMembership,
  closeMembershipsOfGroup,
  openMembership,
  reopenMemberships,
} from "./member_history.js";

export async function addMemberWithStatus(groupId, userId, role = "member", options = {}) {
  const existing = await getMember(groupId, userId);
  if (existing) return { member: existing, created: false };
  const now = isoUtc();
  try {
    const id = await insertRow("group_members", {
      group_id: groupId,
      user_id: userId,
      role,
      created_at: now,
      updated_at: now,
    });
    if (options.recordHistory !== false) await openMembership(groupId, userId, role, now);
    return { member: await getMemberById(id), created: true };
  } catch (error) {
    const raced = await getMember(groupId, userId);
    if (!raced) throw error;
    return { member: raced, created: false };
  }
}

export async function addMember(groupId, userId, role = "member") {
  const { member, created } = await addMemberWithStatus(groupId, userId, role);
  if (!created && role && member.role !== role) {
    await updateRow("group_members", { role, updated_at: isoUtc() }, "id = :id", { ":id": member.id });
    return await getMemberById(member.id);
  }
  return member;
}

export async function getMember(groupId, userId) {
  return await selectOne(
    sql`SELECT * FROM group_members WHERE ${and(eq("group_id", groupId), eq("user_id", userId))} LIMIT 1`,
  );
}

export async function countAdmins(groupId) {
  const row = await selectOne(
    sql`SELECT COUNT(*) AS count FROM group_members WHERE ${and(eq("group_id", groupId), eq("role", "admin"))}`,
  );
  return Number(row?.count ?? 0);
}

export async function countTeachers(groupId) {
  const row = await selectOne(
    sql`SELECT COUNT(*) AS count FROM group_members WHERE ${and(eq("group_id", groupId), sql`role IN ('admin', 'owner')`)}`,
  );
  return Number(row?.count ?? 0);
}

export async function countOwners(groupId) {
  const row = await selectOne(
    sql`SELECT COUNT(*) AS count FROM group_members WHERE ${and(eq("group_id", groupId), eq("role", "owner"))}`,
  );
  return Number(row?.count ?? 0);
}

// Setup never lowers an existing owner role
export async function ensureMemberRole(groupId, userId, role) {
  const member = await getMember(groupId, userId);
  if (!member) return await addMember(groupId, userId, role);
  if (member.role === "member" && role !== "member") {
    return await setMemberRole(groupId, userId, role);
  }
  return member;
}

export async function setMemberRole(groupId, userId, role) {
  const member = await getMember(groupId, userId);
  if (!member) return null;
  if (member.role !== role) {
    await updateRow("group_members", { role, updated_at: isoUtc() }, "id = :id", { ":id": member.id });
    return await getMemberById(member.id);
  }
  return member;
}

export async function getUserGroups(userId) {
  return await selectAll(sql`
    SELECT m.* FROM group_members m
    JOIN groups g ON g.id = m.group_id
    WHERE m.user_id = ${userId} AND g.is_active = 1
    ORDER BY m.group_id
  `);
}

// Removing membership revokes access while personal data and history remain
export async function removeMember(groupId, userId, { reason = null, at = null } = {}) {
  const member = await getMember(groupId, userId);
  if (!member) return { removed: false, member: null, at: null };
  const when = at ?? isoUtc();
  await closeMembership(groupId, userId, when, reason);
  await deleteRows(
    "group_members",
    "group_id = :group_id AND user_id = :user_id",
    { ":group_id": groupId, ":user_id": userId },
  );
  return { removed: true, member, at: when };
}

// Bot departure removes every current membership row
export async function removeMembersOfGroup(groupId, { reason = null, at = null } = {}) {
  const members = await getGroupMembers(groupId);
  const when = at ?? isoUtc();
  await closeMembershipsOfGroup(groupId, when, reason);
  const removed = await deleteRows("group_members", "group_id = :group_id", { ":group_id": groupId });
  return { removed, members, at: when };
}

// Only members removed by deactivation return when the group reactivates
export async function restoreMembersOfGroup(groupId, leftAt) {
  const reopened = await reopenMemberships(groupId, leftAt);
  for (const row of reopened) {
    await addMemberWithStatus(groupId, row.user_id, row.role, { recordHistory: false });
  }
  return reopened;
}

export async function getGroupMembers(groupId) {
  // Join order decides which teacher becomes the first owner
  return await selectAll(
    sql`SELECT * FROM group_members WHERE ${eq("group_id", groupId)} ORDER BY created_at, id`,
  );
}

export async function getGroupMembersWithUsers(groupId) {
  const members = await getGroupMembers(groupId);
  if (members.length === 0) return [];
  const userIds = [...new Set(members.map((member) => member.user_id))];
  const userRows = await selectAll(sql`SELECT * FROM users WHERE ${inArray("id", userIds)}`);
  const usersById = new Map(userRows.map((row) => [row.id, row]));
  return members
    .filter((member) => usersById.has(member.user_id))
    .map((member) => ({ member, user: usersById.get(member.user_id) }));
}

// Teachers and owners are excluded from student assignments and progress
export async function getGroupStudentsWithUsers(groupId) {
  const rows = await getGroupMembersWithUsers(groupId);
  return rows.filter((row) => row.member.role === "member");
}

export async function getGroupStudents(groupId) {
  return await selectAll(
    sql`SELECT * FROM group_members WHERE ${and(eq("group_id", groupId), eq("role", "member"))}`,
  );
}

export async function listTeacherUserIds() {
  const rows = await selectAll(sql`
    SELECT DISTINCT u.telegram_id FROM users u
    JOIN group_members m ON m.user_id = u.id
    JOIN groups g ON g.id = m.group_id
    WHERE m.role IN ('admin', 'owner') AND g.is_active = 1
    ORDER BY u.telegram_id
  `);
  return rows.map((row) => Number(row.telegram_id)).filter((id) => Number.isFinite(id));
}

export async function isTeacherOfAnyGroup(userId) {
  const rows = await selectAll(sql`
    SELECT COUNT(*) AS count FROM group_members m
    JOIN groups g ON g.id = m.group_id
    WHERE m.user_id = ${userId}
      AND m.role IN ('admin', 'owner')
      AND g.is_active = 1
  `);
  return Number(rows[0]?.count ?? 0) > 0;
}

export async function getGroupAdminUsers(groupId) {
  return await selectAll(sql`
    SELECT * FROM users
    WHERE id IN (
      SELECT user_id FROM group_members
      WHERE ${and(eq("group_id", groupId), sql`role IN ('admin', 'owner')`)}
    )
    ORDER BY id
  `);
}

async function getMemberById(memberId) {
  return await selectOne(sql`SELECT * FROM group_members WHERE ${eq("id", memberId)} LIMIT 1`);
}
