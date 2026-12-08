// Recent speakers are stored because the platform does not deliver reply metadata

import { and, eq, execute, insertRow, selectAll, sql } from "../db.js";
import { isoUtc } from "../time.js";

const KEEP_PER_CHAT = 500;

// Duplicate Telegram messages are ignored
export async function recordGroupMessage({
  chatId,
  messageId,
  threadId = null,
  userId,
  username = null,
}) {
  if (!Number.isFinite(chatId) || !Number.isFinite(messageId) || !Number.isFinite(userId)) {
    return false;
  }

  try {
    await insertRow("group_messages", {
      chat_id: chatId,
      message_id: messageId,
      thread_id: threadId ?? null,
      user_id: userId,
      username: username ?? null,
      created_at: isoUtc(),
    });
  } catch (error) {
    const message = String(error?.message ?? "");
    if (message.includes("UNIQUE constraint failed") || message.includes("uq_group_message")) {
      return false;
    }
    throw error;
  }

  await pruneOldMessages(chatId);
  return true;
}

async function pruneOldMessages(chatId) {
  await execute(
    "DELETE FROM group_messages WHERE chat_id = :chat AND id NOT IN (" +
      "SELECT id FROM group_messages WHERE chat_id = :chat ORDER BY id DESC LIMIT :keep)",
    { ":chat": chatId, ":keep": KEEP_PER_CHAT },
  );
}

// Recent speakers are scoped to the requested topic when one exists
export async function recentGroupPosters(chatId, threadId = null, limit = 20) {
  const scope = threadId === null || threadId === undefined
    ? eq("chat_id", chatId)
    : and(eq("chat_id", chatId), eq("thread_id", threadId));

  return await selectAll(sql`
    SELECT user_id, username, MAX(created_at) AS last_seen, MAX(message_id) AS last_message
    FROM group_messages
    WHERE ${scope}
    GROUP BY user_id
    ORDER BY last_seen DESC, last_message DESC
    LIMIT ${limit}
  `);
}
