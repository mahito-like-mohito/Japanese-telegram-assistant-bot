
import { and, selectAll, selectOne, sql } from "../db.js";
import { normalizeAssignment } from "./assignments.js";
import { inFragment } from "../_shared.js";

const IN_REVIEW = "in_review";

export async function listSubmissionsForReview(groupIds, limit = 20) {
  if (!groupIds || groupIds.length === 0) return [];
  const joined = await selectAll(sql`
    SELECT s.id AS submission_id, s.assignment_id AS assignment_id, s.user_id AS user_id
    FROM submissions s
    JOIN assignments a ON a.id = s.assignment_id
    WHERE ${and(inFragment("a.group_id", groupIds), sql`s.status = ${IN_REVIEW}`)}
    ORDER BY s.submitted_at
    LIMIT ${limit}
  `);
  if (joined.length === 0) return [];

  const submissionIds = joined.map((row) => row.submission_id);
  const assignmentIds = [...new Set(joined.map((row) => row.assignment_id))];
  const userIds = [...new Set(joined.map((row) => row.user_id))];

  const submissionRows = await selectAll(
    sql`SELECT * FROM submissions WHERE ${inFragment("id", submissionIds)}`,
  );
  const assignmentRows = await selectAll(
    sql`SELECT * FROM assignments WHERE ${inFragment("id", assignmentIds)}`,
  );
  const userRows = await selectAll(sql`SELECT * FROM users WHERE ${inFragment("id", userIds)}`);

  const submissionsById = new Map(submissionRows.map((row) => [row.id, row]));
  const assignmentsById = new Map(assignmentRows.map((row) => [row.id, normalizeAssignment(row)]));
  const usersById = new Map(userRows.map((row) => [row.id, row]));

  return joined.map((row) => ({
    submission: submissionsById.get(row.submission_id) ?? null,
    assignment: assignmentsById.get(row.assignment_id) ?? null,
    user: usersById.get(row.user_id) ?? null,
  }));
}

export async function countPendingByGroup(groupIds) {
  if (!groupIds || groupIds.length === 0) return [];
  const rows = await selectAll(sql`
    SELECT a.group_id AS group_id, COUNT(*) AS pending
    FROM submissions s
    JOIN assignments a ON a.id = s.assignment_id
    WHERE ${and(inFragment("a.group_id", groupIds), sql`s.status = ${IN_REVIEW}`)}
    GROUP BY a.group_id
  `);
  return rows.map((row) => ({
    group_id: row.group_id,
    pending: Number(row.pending ?? 0),
  }));
}

export async function userCanManageSubmission(submissionId, groupIds) {
  if (!groupIds || groupIds.length === 0) return false;
  const row = await selectOne(sql`
    SELECT s.id AS id
    FROM submissions s
    JOIN assignments a ON a.id = s.assignment_id
    WHERE ${and(sql`s.id = ${submissionId}`, inFragment("a.group_id", groupIds))}
  `);
  return row !== null;
}
