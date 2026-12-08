
import { api } from "sdk";

import { loadSettings } from "../config.js";
import { execute, selectAll, sql } from "../db.js";
import { listUsers } from "../users.js";
import { rtlBlock } from "../text.js";
import { todayIn } from "../time.js";
import { asDate, asIso, utcNowIso } from "../_shared.js";
import { faNum } from "./exam.js";
import { normalize, t } from "./locale.js";
import { resolveTimezone } from "./vocab_stats.js";

export function reminderText(locale, due) {
  const loc = normalize(locale);
  const number = loc === "fa" ? faNum(due) : String(due);
  return t(loc, "vocab_due_reminder", { n: number });
}

export async function sendVocabDueReminders(now = null) {
  const current = asIso(now) ?? utcNowIso();
  const settings = await loadSettings();

  const rows = await selectAll(sql`
    SELECT user_id, COUNT(*) AS count FROM vocab_cards
    WHERE due_at <= ${current}
    GROUP BY user_id
  `);
  if (rows.length === 0) return { processed: 0, sent: 0, failed: 0 };

  const dueMap = new Map(rows.map((row) => [row.user_id, Number(row.count ?? 0)]));
  const users = (await listUsers()).filter((user) => dueMap.has(user.id));

  let sent = 0;
  let failed = 0;

  for (const user of users) {
    const due = dueMap.get(user.id) ?? 0;
    if (due <= 0) continue;
    const tzName = resolveTimezone(user.timezone, settings.timezone);
    const today = todayIn(tzName, asDate(current));
    const last = user.last_vocab_reminder_at;
    if (last && todayIn(tzName, asDate(last)) >= today) continue;
    try {
      await api.sendMessage({
        chat_id: user.telegram_id,
        text: rtlBlock([reminderText(user.locale, due)]),
      });
    } catch {
      failed += 1;
      continue;
    }
    await execute("UPDATE users SET last_vocab_reminder_at = :stamp, updated_at = :stamp WHERE id = :id", {
      ":stamp": current,
      ":id": user.id,
    });
    sent += 1;
  }

  return { processed: dueMap.size, sent, failed };
}
