
import { deleteRows, execute, selectAll, selectOne, sql, eq, insertRow, updateRow } from "./db.js";
import { deleteAuditForUser } from "./repo/audit.js";
import { deleteMembershipsOfUser } from "./repo/member_history.js";
import { deleteSubmissionRows, deleteSubmissionUploadsForUser } from "./repo/submissions.js";
import { deleteVocabRows } from "./repo/vocab.js";
import { isoUtc } from "./time.js";

export const LOCALES = ["en", "fa"];
export const THEMES = ["light", "dark"];

// Telegram profile data is refreshed on every call and the unique constraint resolves concurrent inserts
export async function getOrCreateUser(telegramId, username = null, firstName = null) {
  const existing = await getUserByTelegramId(telegramId);
  if (existing) {
    const data = { updated_at: isoUtc() };
    if (username && existing.username !== username) data.username = username;
    if (firstName && existing.first_name !== firstName) data.first_name = firstName;
    if (Object.keys(data).length > 1) {
      await updateRow("users", data, "id = :id", { ":id": existing.id });
      return { ...existing, ...data };
    }
    return existing;
  }

  const now = isoUtc();
  try {
    const id = await insertRow("users", {
      telegram_id: telegramId,
      username,
      first_name: firstName,
      timezone: "Asia/Tehran",
      created_at: now,
      updated_at: now,
    });
    return {
      id,
      telegram_id: telegramId,
      username,
      first_name: firstName,
      locale: null,
      theme: null,
      seen_guide: false,
      timezone: "Asia/Tehran",
    };
  } catch (error) {
    const raced = await getUserByTelegramId(telegramId);
    if (!raced) throw error;
    return raced;
  }
}

export async function getUserByTelegramId(telegramId) {
  const row = await selectOne(
    sql`SELECT * FROM users WHERE ${eq("telegram_id", telegramId)} LIMIT 1`,
  );
  return row;
}

export async function getUserById(userId) {
  const row = await selectOne(sql`SELECT * FROM users WHERE ${eq("id", userId)} LIMIT 1`);
  return row;
}

// The guide is claimed atomically so simultaneous start messages cannot show it twice
export async function claimFirstGuide(userId) {
  const result = await execute(
    "UPDATE users SET seen_guide = 1, updated_at = :updated_at " +
      "WHERE id = :id AND seen_guide = 0",
    { ":id": userId, ":updated_at": isoUtc() },
  );
  return (result?.rowsAffected ?? 0) > 0;
}

export async function getUserByUsername(username) {
  const key = String(username ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!key) return null;
  return await selectOne(
    sql`SELECT * FROM users WHERE LOWER(username) = ${key} LIMIT 1`,
  );
}

export async function setPreferences(userId, { locale = null, theme = null } = {}) {
  const user = await getUserById(userId);
  if (!user) return null;

  const data = { updated_at: isoUtc() };
  if (LOCALES.includes(locale) && user.locale !== locale) data.locale = locale;
  if (THEMES.includes(theme) && user.theme !== theme) data.theme = theme;

  await updateRow("users", data, "id = :id", { ":id": userId });
  return { ...user, ...data };
}

export async function listUsers() {
  return await selectAll(sql`SELECT * FROM users ORDER BY id`);
}

// Foreign keys are unavailable so all dependent rows must be deleted explicitly
export async function deleteUser(userId) {
  const user = await selectOne(sql`SELECT * FROM users WHERE ${eq("id", userId)} LIMIT 1`);
  if (!user) return false;

  await deleteRows("group_members", "user_id = :user_id", { ":user_id": userId });
  await deleteMembershipsOfUser(userId);

  const submissions = await selectAll(sql`SELECT id FROM submissions WHERE ${eq("user_id", userId)}`);
  if (submissions.length > 0) await deleteSubmissionRows(submissions.map((row) => row.id));

  await deleteRows("assignment_hides", "user_id = :user_id", { ":user_id": userId });

  await deleteSubmissionUploadsForUser(userId);

  const cards = await selectAll(sql`SELECT id FROM vocab_cards WHERE ${eq("user_id", userId)}`);
  if (cards.length > 0) await deleteVocabRows(cards.map((row) => row.id));
  await deleteRows("vocab_reviews", "user_id = :user_id", { ":user_id": userId });

  await deleteAuditForUser(user.telegram_id);
  await deleteRows("users", "id = :id", { ":id": userId });
  return true;
}
