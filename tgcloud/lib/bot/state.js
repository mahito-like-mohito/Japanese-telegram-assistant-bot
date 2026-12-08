// Conversation state persists because serverless invocations have no durable memory

import { and, deleteRows, eq, insertRow, selectOne, sql, updateRow } from "../db.js";
import { isoUtc } from "../time.js";

export const AssignmentState = {
  GROUP: "assignment.group",
  TITLE: "assignment.title",
  DESCRIPTION: "assignment.description",
  FILE: "assignment.file",
  MONTH: "assignment.month",
  START_DAY: "assignment.start_day",
  END_DAY: "assignment.end_day",
  SLOTS: "assignment.slots",
  CONFIRM: "assignment.confirm",
};

export const SubmissionState = {
  WAITING_FILE: "submission.waiting_file",
  VOCAB_CONFIRM: "submission.vocab_confirm",
};

export const DeletionState = {
  MENU: "deletion.menu",
  PICKING: "deletion.picking",
  CONFIRM: "deletion.confirm",
};

export async function getState(chatId, userId) {
  const row = await selectOne(
    sql`SELECT state, payload, updated_at FROM bot_states
        WHERE ${and(eq("chat_id", chatId), eq("user_id", userId))} LIMIT 1`,
  );
  if (!row) return null;
  return {
    state: row.state,
    payload: parsePayload(row.payload),
    updatedAt: row.updated_at,
  };
}

export async function setState(chatId, userId, state, payload = null) {
  const current = await getState(chatId, userId);
  const base = current?.payload ?? {};
  const next = payload === null || payload === undefined ? { ...base } : { ...base, ...payload };
  const now = isoUtc();
  const body = JSON.stringify(next);

  if (current) {
    await updateRow(
      "bot_states",
      { state, payload: body, updated_at: now },
      "chat_id = :chat_id AND user_id = :user_id",
      { ":chat_id": chatId, ":user_id": userId },
    );
    return { state, payload: next, updatedAt: now };
  }

  try {
    await insertRow("bot_states", {
      chat_id: chatId,
      user_id: userId,
      state,
      payload: body,
      updated_at: now,
    });
  } catch (error) {
    // The unique constraint resolves concurrent state inserts with an update
    await updateRow(
      "bot_states",
      { state, payload: body, updated_at: now },
      "chat_id = :chat_id AND user_id = :user_id",
      { ":chat_id": chatId, ":user_id": userId },
    );
  }
  return { state, payload: next, updatedAt: now };
}

export async function clearState(chatId, userId) {
  return await deleteRows("bot_states", "chat_id = :chat_id AND user_id = :user_id", {
    ":chat_id": chatId,
    ":user_id": userId,
  });
}

function parsePayload(raw) {
  if (raw === null || raw === undefined || raw === "") return {};
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
