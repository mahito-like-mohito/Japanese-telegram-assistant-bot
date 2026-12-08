
import { getSlot, normalize } from "./reminder_slots.js";
import { iterDates, localDatetime } from "./schedule_window.js";
import { asDate } from "../_shared.js";

export function buildSlotReminders(dateRange, slotKeys, tzName, now) {
  const planned = [];
  const current = asDate(now)?.getTime() ?? 0;
  const keys = normalize(slotKeys);
  for (const day of iterDates(dateRange)) {
    for (const key of keys) {
      const slot = getSlot(key);
      const runAt = localDatetime(day, slot.hour, tzName);
      if (asDate(runAt).getTime() <= current) continue;
      planned.push({ runAt, slotKey: key });
    }
  }
  planned.sort((first, second) => asDate(first.runAt).getTime() - asDate(second.runAt).getTime());
  return planned;
}
