
import { badRequest, currentUser, fieldIntList, forbidden } from "../lib/api.js";
import { buildScope, performDelete } from "../lib/services/deletion.js";

export default async function runDelete(input, ctx) {
  const user = await currentUser(ctx);

  const assignmentIds = fieldIntList(input, "assignment_ids");
  if (assignmentIds.length === 0) {
    badRequest("empty_selection", "assignment_ids must not be empty");
  }

  const scope = await buildScope(user, Number(user.telegram_id));
  if (!scope.canDeleteForAll) {
    forbidden("teacher_only", "deleting assignments requires a teacher role");
  }

  const removed = await performDelete(scope, assignmentIds);
  return { removed };
}
