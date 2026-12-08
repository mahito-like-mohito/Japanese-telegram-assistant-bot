// Every entry point runs due work because serverless has no timer
// Unique reminder keys and daily markers prevent duplicate sends

import { getSetting, setSetting } from "../config.js";
import { AUDIT_RETENTION_DAYS, pruneAudit } from "../repo/audit.js";
import { dispatchDueReminders } from "../services/reminders.js";
import { markMissedQuizzes } from "../services/quiz_timeout.js";
import { runRetention } from "../services/retention.js";
import { sendVocabDueReminders } from "../services/vocab_reminder.js";
import { asDate, asIso, utcNowIso } from "../_shared.js";
import { DAY } from "../time.js";

export const AUDIT_PRUNE_KEY = "audit_prune_day";

export const RETENTION_DAY_KEY = "retention_day";

export const TICK_LAST_RUN_KEY = "tick_last_run";

// A minimum tick gap closes the small race between reading and marking reminders
export const TICK_THROTTLE_SECONDS = 45;

// Assignment and vocabulary reminders run independently so one failure cannot block the other
export async function tick(now = null) {
  let reminders = { processed: 0, sent: 0, failed: 0 };
  let vocab = null;
  let missed = 0;
  let pruned = { rows: 0, skipped: true };
  let retention = null;

  try {
    reminders = await dispatchDueReminders(now);
  } catch (error) {
    console.error("reminder tick failed", error);
  }

  try {
    vocab = await sendVocabDueReminders(now);
  } catch (error) {
    console.error("vocab reminder tick failed", error);
  }

  try {
    missed = await markMissedQuizzes(now);
  } catch (error) {
    console.error("missed quiz tick failed", error);
  }

  try {
    pruned = await pruneAuditOnce(now);
  } catch (error) {
    console.error("audit prune failed", error);
  }

  try {
    retention = await runRetentionOnce(now);
  } catch (error) {
    console.error("retention tick failed", error);
  }

  if (reminders.processed > 0) {
    console.info("reminder tick", {
      processed: reminders.processed,
      sent: reminders.sent,
      failed: reminders.failed,
    });
  }
  if (vocab && vocab.processed > 0) {
    console.info("vocab reminder tick", {
      processed: vocab.processed,
      sent: vocab.sent,
      failed: vocab.failed,
    });
  }
  if (missed > 0) {
    console.info("missed quiz tick", { marked: missed });
  }

  return { reminders, vocab, missed, pruned, retention };
}

async function pruneAuditOnce(now = null) {
  const current = asIso(now) ?? utcNowIso();
  const day = current.slice(0, 10);
  if ((await getSetting(AUDIT_PRUNE_KEY)) === day) return { rows: 0, skipped: true };

  const cutoff = new Date(
    new Date(current).getTime() - AUDIT_RETENTION_DAYS * DAY,
  ).toISOString();
  const rows = await pruneAudit(cutoff);
  await setSetting(AUDIT_PRUNE_KEY, day);
  if (rows > 0) console.info("audit log pruned", { rows });
  return { rows, skipped: false };
}

async function runRetentionOnce(now = null) {
  const current = asIso(now) ?? utcNowIso();
  const day = current.slice(0, 10);
  if ((await getSetting(RETENTION_DAY_KEY)) === day) return { skipped: true };

  const result = await runRetention(current);
  await setSetting(RETENTION_DAY_KEY, day);
  const rows = Object.values(result).reduce((sum, item) => sum + Number(item?.rows ?? 0), 0);
  if (rows > 0) console.info("retention pruned", result);
  return { skipped: false, ...result };
}

// Scheduling errors are contained so they cannot break the main bot flow
export async function runDueWork(now = null) {
  const current = asIso(now) ?? utcNowIso();
  try {
    if (await skippedByThrottle(current)) {
      return { skipped: true, reminders: null, vocab: null };
    }
    await setSetting(TICK_LAST_RUN_KEY, current);
  } catch (error) {
    console.error("could not record tick timestamp", error);
  }

  const result = await tick(current);
  return { skipped: false, ...result };
}

async function skippedByThrottle(current) {
  try {
    const last = await getSetting(TICK_LAST_RUN_KEY);
    if (!last) return false;
    const lastMs = asDate(last)?.getTime() ?? NaN;
    const currentMs = asDate(current)?.getTime() ?? NaN;
    if (!Number.isFinite(lastMs) || !Number.isFinite(currentMs)) return false;
    const elapsed = (currentMs - lastMs) / 1000;
    return elapsed >= 0 && elapsed < TICK_THROTTLE_SECONDS;
  } catch (error) {
    console.error("could not read tick timestamp", error);
    return false;
  }
}
