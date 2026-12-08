
import {
  and,
  eq,
  execute,
  inArray,
  selectAll,
  selectOne,
  selectValue,
  sql,
  updateRow,
} from "../db.js";
import { isoUtc } from "../time.js";
import { minuteStamp, toIso } from "../_shared.js";

export const PENDING = "pending";
export const SENT = "sent";
export const FAILED = "failed";
export const CANCELLED = "cancelled";

export function buildUniqueKey(assignmentId, reminderType, runAt) {
  return `a${assignmentId}:${reminderType}:${minuteStamp(runAt)}`;
}

export async function scheduleReminder(assignmentId, groupId, runAt, reminderType) {
  const created = await scheduleReminders([
    { assignmentId, groupId, runAt, reminderType },
  ]);
  return created[0] ?? null;
}

// Batched writes keep long reminder schedules within serverless invocation limits
export async function scheduleReminders(items) {
  if (!items || items.length === 0) return [];

  const prepared = [];
  const seen = new Set();
  for (const item of items) {
    const uniqueKey = buildUniqueKey(item.assignmentId, item.reminderType, item.runAt);
    if (seen.has(uniqueKey)) continue;
    seen.add(uniqueKey);
    prepared.push({
      assignmentId: Number(item.assignmentId),
      groupId: Number(item.groupId),
      runAt: toIso(item.runAt),
      reminderType: item.reminderType,
      uniqueKey,
    });
  }

  const keys = prepared.map((item) => item.uniqueKey);
  const existingRows = await selectAll(
    sql`SELECT unique_key FROM reminders WHERE ${inArray("unique_key", keys)}`,
  );
  const existing = new Set(existingRows.map((row) => row.unique_key));
  const missing = prepared.filter((item) => !existing.has(item.uniqueKey));
  if (missing.length === 0) return [];

  const now = isoUtc();
  // Small inserts stay within SQLite bound parameter limits
  const CHUNK_SIZE = 40;
  for (let start = 0; start < missing.length; start += CHUNK_SIZE) {
    const chunk = missing.slice(start, start + CHUNK_SIZE);
    const values = [];
    const params = {};
    chunk.forEach((item, index) => {
      const suffix = `${start + index}`;
      values.push(
        "(:assignment_id_" + suffix + ", :group_id_" + suffix + ", :run_at_" + suffix +
          ", :reminder_type_" + suffix + ", :unique_key_" + suffix + ", :sent_at_" + suffix +
          ", :status_" + suffix + ", :created_at_" + suffix + ", :updated_at_" + suffix + ")",
      );
      params[`:assignment_id_${suffix}`] = item.assignmentId;
      params[`:group_id_${suffix}`] = item.groupId;
      params[`:run_at_${suffix}`] = item.runAt;
      params[`:reminder_type_${suffix}`] = item.reminderType;
      params[`:unique_key_${suffix}`] = item.uniqueKey;
      params[`:sent_at_${suffix}`] = null;
      params[`:status_${suffix}`] = PENDING;
      params[`:created_at_${suffix}`] = now;
      params[`:updated_at_${suffix}`] = now;
    });
    await execute(
      "INSERT OR IGNORE INTO reminders " +
        "(assignment_id, group_id, run_at, reminder_type, unique_key, sent_at, status, created_at, updated_at) " +
        `VALUES ${values.join(", ")}`,
      params,
    );
  }

  const assignmentIds = [...new Set(prepared.map((item) => item.assignmentId))];
  const rows = [];
  for (const assignmentId of assignmentIds) {
    rows.push(...(await listForAssignment(assignmentId)));
  }
  const byKey = new Map(rows.map((row) => [row.unique_key, row]));
  return missing
    .map((item) => byKey.get(item.uniqueKey))
    .filter(Boolean);
}

export async function getByUniqueKey(uniqueKey) {
  return await selectOne(sql`SELECT * FROM reminders WHERE ${eq("unique_key", uniqueKey)} LIMIT 1`);
}

export async function getDueReminders(now, limit = 50) {
  const current = toIso(now);
  return await selectAll(sql`
    SELECT * FROM reminders
    WHERE ${and(sql`run_at <= ${current}`, eq("status", PENDING))}
    ORDER BY run_at
    LIMIT ${limit}
  `);
}

export async function markSent(reminderId, sentAt) {
  const reminder = await getReminderById(reminderId);
  if (!reminder || reminder.status !== PENDING) return null;
  await updateRow(
    "reminders",
    { status: SENT, sent_at: toIso(sentAt), updated_at: isoUtc() },
    "id = :id",
    { ":id": reminderId },
  );
  return null;
}

export async function markFailed(reminderId) {
  const reminder = await getReminderById(reminderId);
  if (!reminder || reminder.status !== PENDING) return null;
  await updateRow("reminders", { status: FAILED, updated_at: isoUtc() }, "id = :id", { ":id": reminderId });
  return null;
}

// Deactivated groups cancel future reminders while their history remains
export async function cancelPendingReminders(groupId) {
  await execute(
    "UPDATE reminders SET status = :new_status, updated_at = :updated_at " +
      "WHERE group_id = :group_id AND status = :old_status",
    {
      ":new_status": CANCELLED,
      ":updated_at": isoUtc(),
      ":group_id": groupId,
      ":old_status": PENDING,
    },
  );
  return await selectValue(
    sql`SELECT COUNT(*) AS count FROM reminders WHERE ${and(
      eq("group_id", groupId),
      eq("status", CANCELLED),
    )}`,
  );
}

export async function listForAssignment(assignmentId) {
  return await selectAll(
    sql`SELECT * FROM reminders WHERE ${eq("assignment_id", assignmentId)} ORDER BY run_at`,
  );
}

async function getReminderById(reminderId) {
  return await selectOne(sql`SELECT * FROM reminders WHERE ${eq("id", reminderId)} LIMIT 1`);
}
