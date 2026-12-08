// Group commands rely on Telegram admin status while private management uses database roles
// Only owners can change roles and teachers can only review their own work

import { AUDIT_ACTIONS, logAudit } from "../repo/audit.js";
import { listAdminGroupsForUser } from "../repo/groups.js";
import { listMemberships } from "../repo/member_history.js";
import { getGroupMembersWithUsers } from "../repo/members.js";
import { getUserById } from "../users.js";
import {
  ADMIN,
  MEMBER,
  OWNER,
  canManageRoles,
  changeRole,
  ensureGroupOwner,
  isTeacherRole,
} from "./roles.js";

export async function teacherGroups(userId, isSuperadmin = false) {
  return await listAdminGroupsForUser(userId, isSuperadmin);
}

export async function canManageGroup(userId, groupId, isSuperadmin = false) {
  const groups = await teacherGroups(userId, isSuperadmin);
  return groups.some((group) => group.id === groupId);
}

export async function canManageGroupRoles(userId, groupId) {
  return await canManageRoles(groupId, userId);
}

export async function groupTeachers(groupId) {
  const rows = await getGroupMembersWithUsers(groupId);
  return rows.filter((row) => isTeacherRole(row.member.role));
}

export async function groupOwners(groupId) {
  const rows = await getGroupMembersWithUsers(groupId);
  return rows.filter((row) => row.member.role === OWNER);
}

export async function groupStudents(groupId) {
  const rows = await getGroupMembersWithUsers(groupId);
  return rows.filter((row) => row.member.role === MEMBER);
}

export async function wasTeacherOfGroup(userId, groupId) {
  const rows = await listMemberships(groupId);
  return rows.some((row) => row.user_id === userId && isTeacherRole(row.role));
}

// Owners may step down in private chat while another teacher remains
export async function setTeacherRole(groupId, targetUserId, role, actorUserId, options = {}) {
  const result = await changeRole(groupId, targetUserId, role, actorUserId, {
    allowSelfDemote: options.allowSelfDemote === true,
  });

  if (result.ok && result.reason === "changed") {
    const target = await getUserById(targetUserId);
    await logAudit({
      action: AUDIT_ACTIONS.ROLE_CHANGED,
      groupId,
      targetTelegramId: target?.telegram_id ?? null,
      targetUsername: target?.username ?? null,
      source: options.source ?? "command",
      meta: { from: result.previous, to: result.role },
    });
  }

  return result;
}

export { ADMIN, MEMBER, OWNER, ensureGroupOwner };
