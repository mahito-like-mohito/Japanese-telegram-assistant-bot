
import { currentUser, DEFERRED_AI_MIN_BYTES, progressOf, roleFlags } from "../lib/api.js";
import { loadSettings } from "../lib/config.js";
import { userDict } from "../lib/presenters.js";
import { LEVELS, MAX_QUESTIONS, QUESTION_COUNTS } from "../lib/services/ai_feedback.js";
import { SLOT_ORDER, SLOTS } from "../lib/services/reminder_slots.js";
import { runDueWork } from "../lib/bot/tick.js";
import { botInfo } from "../lib/bot/_helpers.js";
import { listPendingSubmissionUploads } from "../lib/repo/submissions.js";

export default async function me(input, ctx) {
  const user = await currentUser(ctx);
  const roles = await roleFlags(user);
  const settings = await loadSettings();
  let bot = { username: null };
  try {
    bot = await botInfo();
  } catch (error) {
    console.error("could not read the bot identity", error);
  }
  // Opening the Mini App runs due work because serverless has no timer
  await runDueWork();
  // Resumable AI jobs are returned so interrupted summaries finish on a later open
  const pendingCutoff = new Date(Date.now() - 30000).toISOString();
  const pendingUploads = await listPendingSubmissionUploads(user.id, pendingCutoff);
  const pendingAi = pendingUploads
    .filter((row) => Number(row.file_size ?? 0) > DEFERRED_AI_MIN_BYTES)
    .map((row) => ({
      assignment_id: Number(row.assignment_id),
      upload_id: String(row.upload_id),
    }));
  return {
    user: userDict(user, roles.superadmin, roles.teacher),
    progress: await progressOf(user.id),
    pending_ai: pendingAi,
    config: {
      question_counts: [...QUESTION_COUNTS],
      max_questions: MAX_QUESTIONS,
      levels: [...LEVELS],
      bot_username: bot.username,
      default_locale: settings.default_locale || "fa",
      reminder_slots: SLOT_ORDER.map((key) => ({ key, hour: SLOTS[key].hour })),
    },
  };
}
