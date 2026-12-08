
import { currentUser, flag, progressOf } from "../lib/api.js";
import { assignmentDict } from "../lib/presenters.js";
import {
  getActiveAssignmentsForUser,
  getPastAssignmentsForUser,
} from "../lib/repo/assignments.js";
import { getGroup } from "../lib/repo/groups.js";
import { quizStateForUser } from "../lib/repo/quizzes.js";
import { getStatusesForUser } from "../lib/repo/submissions.js";
import { utcnow } from "../lib/services/assignments.js";
import { isOccupied, sortKey } from "../lib/services/submission_status.js";

export default async function assignments(input, ctx) {
  const user = await currentUser(ctx);
  const history = flag(input?.history);
  const now = utcnow();

  const list = history
    ? await getPastAssignmentsForUser(user.id, now)
    : await getActiveAssignmentsForUser(user.id, now);

  const progress = await progressOf(user.id);
  if (list.length === 0) {
    return { assignments: [], counts: countsOf([]), progress, history };
  }

  const ids = list.map((assignment) => assignment.id);
  const statuses = await getStatusesForUser(user.id, ids);
  const quizzes = await quizStateForUser(user.id, ids);

  const ordered = history ? list : sortAssignments(list, statuses);

  const groups = new Map();
  for (const assignment of ordered) {
    if (groups.has(assignment.group_id)) continue;
    groups.set(assignment.group_id, await getGroup(assignment.group_id));
  }

  const items = [];
  for (const assignment of ordered) {
    const group = groups.get(assignment.group_id) ?? null;
    const tzName = group ? group.timezone : user.timezone;
    const status = statuses[assignment.id] ?? null;
    const payload = assignmentDict(assignment, status, tzName, group);
    payload.can_submit = !history && !isOccupied(status);
    if (quizzes[assignment.id]) {
      payload.quiz = quizzes[assignment.id];
    }
    items.push(payload);
  }

  return { assignments: items, counts: countsOf(items), progress, history };
}

function countsOf(items) {
  const counts = { total: items.length, submittable: 0 };
  for (const item of items) {
    const key = item.status || "not_submitted";
    counts[key] = (counts[key] ?? 0) + 1;
    if (item.can_submit) counts.submittable += 1;
  }
  return counts;
}

function sortAssignments(assignments, statuses) {
  return [...assignments].sort((left, right) => {
    const leftKey = sortKey(statuses[left.id] ?? null);
    const rightKey = sortKey(statuses[right.id] ?? null);
    if (leftKey !== rightKey) return leftKey - rightKey;
    // Fixed ISO timestamps allow chronological text comparison
    if (left.due_at === right.due_at) return 0;
    return left.due_at < right.due_at ? -1 : 1;
  });
}
