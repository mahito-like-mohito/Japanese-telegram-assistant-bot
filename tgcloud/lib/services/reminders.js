
import { api } from "sdk";

import { getHidersOfAssignment } from "../repo/hides.js";
import { getAssignment } from "../repo/assignments.js";
import { getGroupStudentsWithUsers } from "../repo/members.js";
import { getGroup } from "../repo/groups.js";
import {
  getDueReminders,
  markFailed,
  markSent,
  scheduleReminders,
} from "../repo/reminders.js";
import { getSubmittedUserIds } from "../repo/submissions.js";
import { asDate, asIso, utcNowIso } from "../_shared.js";
import { slotGroupText, slotReminderText } from "./reminder_messages.js";
import { buildSlotReminders } from "./reminder_plan.js";
import { decode, reminderType, slotFromReminderType } from "./reminder_slots.js";
import { DateRange } from "./schedule_window.js";

export const STALE_AFTER_SECONDS = 6 * 3600;

export async function scheduleForAssignment(assignment, tzName = null, now = null) {
  const current = asIso(now) ?? utcNowIso();
  const tz = tzName || "Asia/Tehran";
  const slotKeys = decode(assignment.reminder_slots);
  if (slotKeys.length === 0) return [];

  const window = new DateRange(assignment.starts_on, assignment.ends_on);
  const planned = buildSlotReminders(window, slotKeys, tz, current);

  const items = planned.map((item) => ({
    assignmentId: assignment.id,
    groupId: assignment.group_id,
    runAt: item.runAt,
    reminderType: reminderType(item.slotKey),
  }));
  return await scheduleReminders(items);
}

export async function dispatchDueReminders(now = null) {
  const current = asIso(now) ?? utcNowIso();
  const currentMs = asDate(current).getTime();
  const due = await getDueReminders(current);

  let sent = 0;
  let failed = 0;

  for (const reminder of due) {
    const ageSeconds = (currentMs - (asDate(reminder.run_at)?.getTime() ?? 0)) / 1000;
    if (ageSeconds > STALE_AFTER_SECONDS) {
      await markFailed(reminder.id);
      failed += 1;
      continue;
    }

    const assignment = await getAssignment(reminder.assignment_id);
    const group = await getGroup(reminder.group_id);
    if (!assignment || !group || !group.is_active) {
      await markFailed(reminder.id);
      failed += 1;
      continue;
    }

    try {
      await dispatchSlotReminder(assignment, group, reminder);
      await markSent(reminder.id, utcNowIso());
      sent += 1;
    } catch {
      await markFailed(reminder.id);
      failed += 1;
    }
  }

  return { processed: due.length, sent, failed };
}

export async function dispatchSlotReminder(assignment, group, reminder) {
  const slot = slotFromReminderType(reminder.reminder_type);
  if (!slot) {
    throw new Error(`unknown reminder type: ${reminder.reminder_type}`);
  }

  const submitted = await getSubmittedUserIds(assignment.id);
  const hidden = await getHidersOfAssignment(assignment.id);
  // Teachers receive no private reminders and are excluded from student progress
  const rows = await getGroupStudentsWithUsers(group.id);
  const visible = rows.filter(({ member }) => !hidden.has(member.user_id));
  const pending = visible.filter(({ member }) => !submitted.has(member.user_id));

  await api.sendMessage({
    chat_id: group.chat_id,
    text: slotGroupText(assignment, slot, pending.length, visible.length),
    parse_mode: "HTML",
  });

  for (const { user } of pending) {
    try {
      await api.sendMessage({
        chat_id: user.telegram_id,
        text: slotReminderText(assignment, slot, user.locale ?? "fa"),
        parse_mode: "HTML",
      });
    } catch {
      continue;
    }
  }
}
