// Owners manage roles while teachers only manage assignments
// The last owner and the global admin cannot be demoted

import { loadSettings } from "../config.js";
import { getUserById } from "../users.js";
import {
  countOwners,
  countTeachers,
  getGroupMembersWithUsers,
  getMember,
  setMemberRole,
} from "../repo/members.js";
import { textsFor } from "../bot/texts.js";

export const OWNER = "owner";
export const ADMIN = "admin";
export const MEMBER = "member";

export const ROLE_WORDS = {
  owner: OWNER,
  main_admin: OWNER,
  mainadmin: OWNER,
  full_access: OWNER,
  "مدیر اصلی": OWNER,
  "ادمین اصلی": OWNER,
  "مالک": OWNER,
  admin: ADMIN,
  teacher: ADMIN,
  "معلم": ADMIN,
  "ادمین": ADMIN,
  student: MEMBER,
  member: MEMBER,
  "شاگرد": MEMBER,
  "عضو": MEMBER,
};

export function parseRole(word) {
  if (typeof word !== "string") return null;
  const key = word.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ROLE_WORDS, key) ? ROLE_WORDS[key] : null;
}

export function isTeacherRole(role) {
  return role === ADMIN || role === OWNER;
}

export function roleLabel(role, locale = "fa") {
  return textsFor(locale).roleLabel(role);
}

// Older groups receive an owner from their first teacher and global admins always remain owners
export async function ensureGroupOwner(groupId) {
  const rows = await getGroupMembersWithUsers(groupId);
  const globalAdmins = await globalAdminTelegramIds();

  for (const row of rows) {
    if (!globalAdmins.has(Number(row.user.telegram_id))) continue;
    if (!isTeacherRole(row.member.role)) continue;
    if (row.member.role === OWNER) return row;
    await setMemberRole(groupId, row.member.user_id, OWNER);
    return { member: { ...row.member, role: OWNER }, user: row.user };
  }

  const owners = rows.filter((row) => row.member.role === OWNER);
  if (owners.length > 0) return owners[0];

  const admins = rows.filter((row) => row.member.role === ADMIN);
  if (admins.length === 0) return null;

  const candidate = admins[0];
  await setMemberRole(groupId, candidate.member.user_id, OWNER);
  return { member: { ...candidate.member, role: OWNER }, user: candidate.user };
}

export async function globalAdminTelegramIds() {
  const settings = await loadSettings();
  return new Set((settings.adminIds ?? []).map(Number));
}

export async function isGlobalAdminUser(userId) {
  const user = await getUserById(userId);
  if (!user) return false;
  const ids = await globalAdminTelegramIds();
  return ids.has(Number(user.telegram_id));
}

// Only owners and global admins can change roles
export async function canManageRoles(groupId, actorUserId) {
  await ensureGroupOwner(groupId);
  if (await actorIsSuperadmin(actorUserId)) return true;
  const actor = await getMember(groupId, actorUserId);
  return actor?.role === OWNER;
}

export async function actorIsSuperadmin(actorUserId) {
  const user = await getUserById(actorUserId);
  if (!user) return false;
  const settings = await loadSettings();
  return (settings.adminIds ?? []).includes(Number(user.telegram_id));
}

// Role guards protect global admins and preserve at least one owner and one teacher
export async function changeRole(
  groupId,
  targetUserId,
  role,
  actorUserId,
  { allowSelfDemote = false } = {},
) {
  const member = await getMember(groupId, targetUserId);
  if (!member) {
    return { ok: false, reason: "not_member", role: "", previous: "" };
  }

  const previous = member.role;
  if (previous === role) {
    return { ok: true, reason: "unchanged", role, previous };
  }


  if (role !== OWNER && (await isGlobalAdminUser(targetUserId))) {
    return { ok: false, reason: "global_admin_protected", role: "", previous };
  }

  const canManage = await canManageRoles(groupId, actorUserId);
  const actor = await getMember(groupId, actorUserId);
  const actorIsTeacher = isTeacherRole(actor?.role);
  const selfDemotion = targetUserId === actorUserId && role === MEMBER && actorIsTeacher;

  if (!canManage) {
    // Teachers may step down only when another teacher remains
    if (!(selfDemotion && allowSelfDemote)) {
      return { ok: false, reason: "not_owner", role: "", previous };
    }
  }

  if (previous === OWNER && role !== OWNER) {
    if (targetUserId === actorUserId) {
      if (!allowSelfDemote) {
        return { ok: false, reason: "self_demote", role: "", previous };
      }
      if ((await countOwners(groupId)) <= 1) {
        return { ok: false, reason: "last_owner", role: "", previous };
      }
    } else {
      // Only another owner or a global admin can demote an owner
      const actorIsOwner = actor?.role === OWNER;
      if (!actorIsOwner && !(await actorIsSuperadmin(actorUserId))) {
        return { ok: false, reason: "owner_protected", role: "", previous };
      }
      if ((await countOwners(groupId)) <= 1) {
        return { ok: false, reason: "last_owner", role: "", previous };
      }
    }
  }

  if (previous === ADMIN && role === MEMBER) {
    if (targetUserId === actorUserId && !allowSelfDemote) {
      return { ok: false, reason: "self_demote", role: "", previous };
    }
    if ((await countTeachers(groupId)) <= 1) {
      return { ok: false, reason: "last_admin", role: "", previous };
    }
  }

  await setMemberRole(groupId, targetUserId, role);
  return { ok: true, reason: "changed", role, previous };
}
