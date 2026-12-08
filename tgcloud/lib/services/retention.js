// Each retention policy runs independently so one failure cannot block the others
// Pending reminders vocabulary cards and membership history are never pruned

import { deleteRows } from "../db.js";
import { DAY } from "../time.js";
import { asDate, asIso, utcNowIso } from "../_shared.js";

export const REMINDER_RETENTION_DAYS = 30;

export const VOCAB_REVIEW_RETENTION_DAYS = 60;

export const BOT_STATE_RETENTION_DAYS = 7;

export const SUBMISSION_UPLOAD_RETENTION_DAYS = 1;

export async function runRetention(now = null) {
  const current = asIso(now) ?? utcNowIso();
  const at = asDate(current) ?? new Date();
  const results = {};

  const policies = [
    ["reminders", (at) => pruneReminders(cutoffFor(REMINDER_RETENTION_DAYS, at))],
    ["vocab_reviews", (at) => pruneVocabReviews(cutoffFor(VOCAB_REVIEW_RETENTION_DAYS, at))],
    ["bot_states", (at) => pruneBotStates(cutoffFor(BOT_STATE_RETENTION_DAYS, at))],
    ["submission_uploads", (at) => pruneSubmissionUploads(cutoffFor(SUBMISSION_UPLOAD_RETENTION_DAYS, at))],
  ];

  for (const [name, policy] of policies) {
    try {
      results[name] = { rows: await policy(at) };
    } catch (error) {
      console.error("retention policy failed", name, error);
      results[name] = { rows: 0, error: String(error?.message ?? error) };
    }
  }

  return results;
}

// Only sent or failed reminders expire
export async function pruneReminders(cutoffIso) {
  return await deleteRows(
    "reminders",
    "status != :pending AND run_at < :cutoff",
    { ":pending": "pending", ":cutoff": cutoffIso },
  );
}

// Review history expires while vocabulary cards remain
export async function pruneVocabReviews(cutoffIso) {
  return await deleteRows("vocab_reviews", "reviewed_at < :cutoff", { ":cutoff": cutoffIso });
}

export async function pruneBotStates(cutoffIso) {
  return await deleteRows("bot_states", "updated_at < :cutoff", { ":cutoff": cutoffIso });
}

// Unfinished AI uploads and uncertain deliveries remain available for idempotent repair
export async function pruneSubmissionUploads(cutoffIso) {
  const removable = `
    updated_at < :cutoff
    AND state NOT IN (
      'completing', 'sending', 'send_unknown', 'receipt_received'
    )
    AND NOT (
      state = 'accepted'
      AND ai_state IN ('pending', 'summary_ready', 'finalize_pending', 'failed')
    )
  `;
  const chunks = await deleteRows(
    "submission_upload_chunks",
    "upload_id IN (SELECT upload_id FROM submission_uploads WHERE " + removable + ") " +
      "OR NOT EXISTS (SELECT 1 FROM submission_uploads " +
      "WHERE submission_uploads.upload_id = submission_upload_chunks.upload_id)",
    { ":cutoff": cutoffIso },
  );
  const uploads = await deleteRows(
    "submission_uploads",
    removable,
    { ":cutoff": cutoffIso },
  );
  return chunks + uploads;
}

export function cutoffFor(days, at = null) {
  const base = at ?? new Date();
  return new Date(base.getTime() - days * DAY).toISOString();
}
