
import { currentUser } from "../lib/api.js";
import { assignmentDict, groupDict } from "../lib/presenters.js";
import {
  getActiveAssignmentsForUser,
  listAssignmentsForGroups,
} from "../lib/repo/assignments.js";
import { getGroup } from "../lib/repo/groups.js";
import { getHidersOfAssignment } from "../lib/repo/hides.js";
import { getGroupStudents, getUserGroups } from "../lib/repo/members.js";
import { getStatusesForUser, getSubmittedUserIds } from "../lib/repo/submissions.js";
import { utcnow } from "../lib/services/assignments.js";
import { isTeacherRole } from "../lib/services/roles.js";

export default async function groups(input, ctx) {
  const user = await currentUser(ctx);

  const memberships = await getUserGroups(user.id);
  if (memberships.length === 0) {
    return { groups: [] };
  }

  const now = utcnow();
  const assignments = await getActiveAssignmentsForUser(user.id, now);
  const statuses = await getStatusesForUser(
    user.id,
    assignments.map((assignment) => assignment.id),
  );

  const result = [];
  for (const membership of memberships) {
    const group = await getGroup(membership.group_id);
    if (!group) continue;

    const students = await getGroupStudents(group.id);
    // Teachers see group assignments while students see only their own
    const teacherView = isTeacherRole(membership.role);
    const groupAssignments = teacherView
      ? (await listAssignmentsForGroups([group.id])).filter((item) => item.due_at >= now)
      : assignments.filter((item) => item.group_id === group.id);
    const rows = [];
    for (const assignment of groupAssignments) {
      const submitted = await getSubmittedUserIds(assignment.id);
      const hidden = await getHidersOfAssignment(assignment.id);
      // Hidden assignments are excluded from student counts
      const expected = students.filter((member) => !hidden.has(member.user_id)).length;
      const row = assignmentDict(assignment, statuses[assignment.id] ?? null, group.timezone, group);
      row.teacher_view = teacherView;
      row.progress = {
        done: [...submitted].filter((userId) => !hidden.has(userId)).length,
        expected,
      };
      rows.push(row);
    }

    const payload = groupDict(group);
    payload.role = membership.role;
    payload.member_count = students.length;
    payload.assignments = rows;
    result.push(payload);
  }

  return { groups: result };
}
