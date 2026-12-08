
import { currentUser, forbidden, roleFlags } from "../lib/api.js";
import { loadSettings } from "../lib/config.js";
import { listAdminGroupsForUser } from "../lib/repo/groups.js";
import { buildStudentActivity, DEFAULT_RANGE, normalizeRange } from "../lib/services/analytics.js";

export default async function reportEndpoint(input, ctx) {
  const user = await currentUser(ctx);
  const roles = await roleFlags(user);
  if (!roles.teacher) {
    forbidden("teacher_only", "only a teacher can see the report");
  }

  const payload = input && typeof input === "object" ? input : {};
  const groups = await listAdminGroupsForUser(user.id, roles.superadmin);

  const rawGroupId = payload.group_id;
  const groupId =
    rawGroupId === null || rawGroupId === undefined || rawGroupId === ""
      ? null
      : Number(rawGroupId);
  if (groupId !== null && !groups.some((group) => group.id === groupId)) {
    forbidden("forbidden", "this group is not managed by you");
  }

  const settings = await loadSettings();
  const days = normalizeRange(payload.days ?? DEFAULT_RANGE);
  const studentActivity = await buildStudentActivity({
    groups,
    groupId,
    days,
    timezone: settings.timezone,
  });

  return {
    range: { days },
    student_activity: studentActivity,
    groups: groups.map((group) => ({
      id: group.id,
      title: group.title,
      chat_id: group.chat_id,
    })),
    selected_group: groupId,
  };
}
