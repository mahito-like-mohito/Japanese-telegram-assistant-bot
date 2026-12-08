
import { eq, execute, selectAll, selectOne, sql, updateRow } from "../db.js";
import { isoUtc } from "../time.js";
import { inFragment } from "../_shared.js";

export async function createReview(
  submissionId,
  aiSummary = null,
  status = "pending",
  topic = null,
  sourceVersion = 1,
) {
  const now = isoUtc();
  await execute(
    `INSERT INTO reviews (
       submission_id, ai_summary, topic, source_version, status,
       created_at, updated_at
     ) VALUES (
       :submission_id, :ai_summary, :topic, :source_version, :status,
       :created_at, :updated_at
     )
     ON CONFLICT(submission_id) DO UPDATE SET
       ai_summary = COALESCE(excluded.ai_summary, reviews.ai_summary),
       topic = COALESCE(excluded.topic, reviews.topic),
       source_version = excluded.source_version,
       status = CASE
         WHEN reviews.status IN ('pending_confirmation', 'quiz_ready', 'in_review', 'approved', 'quiz_skipped', 'revision')
           THEN reviews.status
         ELSE excluded.status
       END,
       updated_at = excluded.updated_at`,
    {
      ":submission_id": submissionId,
      ":ai_summary": aiSummary ?? null,
      ":topic": topic ?? null,
      ":source_version": sourceVersion,
      ":status": status,
      ":created_at": now,
      ":updated_at": now,
    },
  );
  return await getReviewForSubmission(submissionId);
}

export async function getReviewForSubmission(submissionId) {
  return await selectOne(
    sql`SELECT * FROM reviews WHERE ${eq("submission_id", submissionId)} LIMIT 1`,
  );
}

export async function listReviewsForSubmissions(submissionIds) {
  if (!submissionIds || submissionIds.length === 0) return [];
  return await selectAll(
    sql`SELECT * FROM reviews WHERE ${inFragment("submission_id", submissionIds)}`,
  );
}

export async function updateReviewAiSummary(
  reviewId,
  aiSummary,
  topic = null,
  expectedVersion = null,
  uploadId = null,
) {
  const nextStatus = aiSummary ? "pending_confirmation" : "failed";
  const versionClause = expectedVersion === null || expectedVersion === undefined
    ? ""
    : " AND source_version = :source_version";
  const uploadClause = uploadId === null || uploadId === undefined
    ? ""
    : ` AND EXISTS (
         SELECT 1 FROM submissions s
         WHERE s.id = reviews.submission_id
           AND s.content_version = :expected_version
           AND s.source_upload_id = :upload_id
           AND s.pending_upload_id IS NULL
       )`;
  const params = {
    ":ai_summary": aiSummary ?? null,
    ":topic": topic ?? null,
    ":next_status": nextStatus,
    ":updated_at": isoUtc(),
    ":id": reviewId,
  };
  if (expectedVersion !== null && expectedVersion !== undefined) {
    params[":source_version"] = expectedVersion;
    params[":expected_version"] = expectedVersion;
  }
  if (uploadId !== null && uploadId !== undefined) {
    params[":upload_id"] = uploadId;
  }
  // One atomic statement prevents late AI summaries from overwriting newer decisions or content
  const result = await execute(
    `UPDATE reviews
     SET ai_summary = :ai_summary,
         topic = :topic,
         status = CASE
           WHEN status IN ('pending_confirmation', 'quiz_ready', 'in_review', 'approved', 'quiz_skipped', 'revision')
             THEN status
           ELSE :next_status
         END,
         updated_at = :updated_at
     WHERE id = :id${versionClause}${uploadClause}`,
    params,
  );
  if (Number(result?.rowsAffected ?? 0) === 0) return null;
  return await getReviewById(reviewId);
}

export async function markReviewQuizReady(reviewId, sourceVersion) {
  const result = await execute(
    `UPDATE reviews
     SET status = 'quiz_ready',
         reviewed_at = :reviewed_at,
         updated_at = :updated_at
     WHERE id = :id
       AND source_version = :source_version
       AND status IN ('pending', 'pending_confirmation', 'quiz_ready')`,
    {
      ":id": reviewId,
      ":source_version": sourceVersion,
      ":reviewed_at": isoUtc(),
      ":updated_at": isoUtc(),
    },
  );
  return Number(result?.rowsAffected ?? 0) > 0;
}

export async function updateReviewStatus(reviewId, status, feedbackFa = null, reviewedBy = null) {
  const review = await getReviewById(reviewId);
  if (!review) return null;
  const data = { status, reviewed_at: isoUtc(), updated_at: isoUtc() };
  if (feedbackFa !== null && feedbackFa !== undefined) data.feedback_fa = feedbackFa;
  if (reviewedBy !== null && reviewedBy !== undefined) data.reviewed_by = reviewedBy;
  await updateRow("reviews", data, "id = :id", { ":id": reviewId });
  return null;
}

async function getReviewById(reviewId) {
  return await selectOne(sql`SELECT * FROM reviews WHERE ${eq("id", reviewId)} LIMIT 1`);
}
