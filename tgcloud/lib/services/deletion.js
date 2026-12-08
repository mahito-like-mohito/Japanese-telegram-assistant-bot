// Deletion applies to every member and cannot be undone

import { loadSettings } from "../config.js";
import { deleteAssignments, listAssignmentsForGroups } from "../repo/assignments.js";
import { getGroupStudents } from "../repo/members.js";
import { listAdminGroupsForUser } from "../repo/groups.js";
import { getApprovedUserIds } from "../repo/submissions.js";

export class DeleteScope {
  constructor(canDeleteForAll, items) {
    this.canDeleteForAll = canDeleteForAll;
    this.items = items;
  }
}

export async function isSuperadmin(telegramId) {
  const settings = await loadSettings();
  return (settings.adminIds ?? []).includes(telegramId);
}

export async function canDeleteForAll(dbUser, telegramId) {
  const groups = await listAdminGroupsForUser(
    dbUser.id,
    await isSuperadmin(telegramId),
  );
  return groups.length > 0;
}

export async function buildScope(dbUser, telegramId) {
  const superadmin = await isSuperadmin(telegramId);
  const isTeacher = await canDeleteForAll(dbUser, telegramId);
  if (!isTeacher) {
    return new DeleteScope(false, []);
  }

  const adminGroups = await listAdminGroupsForUser(dbUser.id, superadmin);
  const groupIds = adminGroups.map((group) => group.id);
  const assignments = await listAssignmentsForGroups(groupIds);
  const items = [];
  for (const assignment of assignments) {
    const members = await getGroupStudents(assignment.group_id);
    const approved = await getApprovedUserIds(assignment.id);
    const memberIds = new Set(members.map((member) => member.user_id));
    const fullyApproved = memberIds.size > 0 && [...memberIds].every((id) => approved.has(id));
    items.push({ assignment, fullyApproved });
  }
  return new DeleteScope(true, items);
}

// Only assignments inside the caller scope can be deleted
export async function performDelete(scope, assignmentIds) {
  const allowed = new Set(scope.items.map((item) => item.assignment.id));
  const targets = (assignmentIds ?? []).filter((assignmentId) => allowed.has(assignmentId));
  if (targets.length === 0) return 0;
  return await deleteAssignments(targets);
}

export function approvedIds(scope) {
  return scope.items.filter((item) => item.fullyApproved).map((item) => item.assignment.id);
}

export function allIds(scope) {
  return scope.items.map((item) => item.assignment.id);
}
