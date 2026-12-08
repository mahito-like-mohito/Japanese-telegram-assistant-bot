
import { currentUser, forbidden } from "../lib/api.js";
import { assignmentDict } from "../lib/presenters.js";
import { getGroup } from "../lib/repo/groups.js";
import { allIds, approvedIds, buildScope } from "../lib/services/deletion.js";

export default async function deleteScope(input, ctx) {
  const user = await currentUser(ctx);

  const scope = await buildScope(user, Number(user.telegram_id));
  if (!scope.canDeleteForAll) {
    forbidden("teacher_only", "deleting assignments requires a teacher role");
  }

  const items = [];
  for (const item of scope.items) {
    const group = await getGroup(item.assignment.group_id);
    const tzName = group ? group.timezone : user.timezone;
    const payload = assignmentDict(item.assignment, null, tzName, group);
    payload.fully_approved = item.fullyApproved;
    items.push(payload);
  }

  return {
    items,
    approved_ids: approvedIds(scope),
    all_ids: allIds(scope),
  };
}
