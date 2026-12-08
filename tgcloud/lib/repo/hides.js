
import { deleteRows, eq, insertRow, selectAll, sql } from "../db.js";
import { isoUtc } from "../time.js";

export async function hideAssignmentsForUser(userId, assignmentIds) {
  if (!assignmentIds || assignmentIds.length === 0) return 0;

  const already = await getHiddenAssignmentIds(userId);
  const fresh = assignmentIds.filter((assignmentId) => !already.has(assignmentId));
  if (fresh.length === 0) return 0;

  const now = isoUtc();
  const inserted = [];
  try {
    for (const assignmentId of fresh) {
      const id = await insertRow("assignment_hides", {
        user_id: userId,
        assignment_id: assignmentId,
        created_at: now,
        updated_at: now,
      });
      inserted.push(id);
    }
  } catch (error) {
    for (const id of inserted) {
      await deleteRows("assignment_hides", "id = :id", { ":id": id });
    }
    const current = await getHiddenAssignmentIds(userId);
    return assignmentIds.filter((id) => current.has(id) && !already.has(id)).length;
  }
  return fresh.length;
}

export async function getHiddenAssignmentIds(userId) {
  const rows = await selectAll(sql`SELECT assignment_id FROM assignment_hides WHERE ${eq("user_id", userId)}`);
  return new Set(rows.map((row) => row.assignment_id));
}

export async function getHidersOfAssignment(assignmentId) {
  const rows = await selectAll(sql`SELECT user_id FROM assignment_hides WHERE ${eq("assignment_id", assignmentId)}`);
  return new Set(rows.map((row) => row.user_id));
}

export async function unhideAllForUser(userId) {
  const hidden = await getHiddenAssignmentIds(userId);
  if (hidden.size === 0) return 0;
  await deleteRows("assignment_hides", "user_id = :user_id", { ":user_id": userId });
  return hidden.size;
}
