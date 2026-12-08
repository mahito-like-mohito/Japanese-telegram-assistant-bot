
import { api } from "sdk";

import { loadSettings } from "../config.js";
import { listAdminGroupsForUser } from "../repo/groups.js";
import { rtlBlock, truncateCaption } from "../text.js";

let botIdentity = null;

export async function botInfo() {
  if (botIdentity) return botIdentity;
  const me = await api.getMe();
  botIdentity = { id: me?.id ?? null, username: me?.username ?? null };
  return botIdentity;
}

export function parseCommand(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return null;

  const body = trimmed.slice(1);
  const spaceIndex = body.search(/\s/);
  const head = spaceIndex === -1 ? body : body.slice(0, spaceIndex);
  const atIndex = head.indexOf("@");
  const name = (atIndex === -1 ? head : head.slice(0, atIndex)).toLowerCase();
  if (!name) return null;

  const args = spaceIndex === -1 ? "" : trimmed.slice(spaceIndex + 1).trim();
  return { name, args };
}

// Invalid assignment payloads must never fall through to the normal guide
export function assignmentIdFromStart(startArgs) {
  const match = /^hw_([1-9]\d*)$/.exec(String(startArgs ?? "").trim());
  if (!match) return null;
  const assignmentId = Number(match[1]);
  return Number.isSafeInteger(assignmentId) ? assignmentId : null;
}

export function isPrivateChat(chat) {
  return (chat?.type ?? "private") === "private";
}

export function startsWithSlash(text) {
  return typeof text === "string" && text.startsWith("/");
}

export function isGroupChat(chat) {
  const type = chat?.type ?? "private";
  return type === "group" || type === "supergroup";
}

// Global bot admins count as group admins without a Telegram lookup
export async function isChatAdmin(chatId, telegramId, isAdmin = false) {
  if (isAdmin) return true;
  try {
    const member = await api.getChatMember({ chat_id: chatId, user_id: telegramId });
    return Boolean(member && ["administrator", "creator"].includes(member.status));
  } catch (error) {
    console.error("could not check chat member", chatId, telegramId, error);
    return false;
  }
}

export function toRtlText(lines) {
  if (Array.isArray(lines)) return rtlBlock(lines);
  return rtlBlock(String(lines ?? "").split("\n"));
}

// Reply metadata is optional because serverless does not currently deliver it
export function repliedMessage(message) {
  if (!message || typeof message !== "object") return null;
  const candidates = [
    message.reply_to_message,
    message.reply_to,
    message.reply,
    message.replyToMessage,
  ];
  for (const candidate of candidates) {
    if (candidate && typeof candidate === "object") return candidate;
  }
  return null;
}

export function repliedAuthor(reply) {
  if (!reply || typeof reply !== "object") return null;
  return reply.from ?? reply.from_user ?? null;
}

export async function sendText(chatId, lines, replyMarkup = undefined) {
  const params = { chat_id: chatId, text: toRtlText(lines), parse_mode: "HTML" };
  if (replyMarkup) params.reply_markup = replyMarkup;
  return await api.sendMessage(params);
}

export async function sendPhoto(chatId, photo, caption, replyMarkup = undefined) {
  const params = {
    chat_id: chatId,
    photo,
    caption: truncateCaption(toRtlText(caption)),
    parse_mode: "HTML",
  };
  if (replyMarkup) params.reply_markup = replyMarkup;
  return await api.sendPhoto(params);
}

export async function sendDocument(chatId, document, caption, replyMarkup = undefined) {
  const params = {
    chat_id: chatId,
    document,
    caption: truncateCaption(toRtlText(caption)),
    parse_mode: "HTML",
  };
  if (replyMarkup) params.reply_markup = replyMarkup;
  return await api.sendDocument(params);
}

export async function editText(chatId, messageId, lines, replyMarkup = undefined) {
  const params = {
    chat_id: chatId,
    message_id: messageId,
    text: toRtlText(lines),
    parse_mode: "HTML",
  };
  if (replyMarkup === null) params.reply_markup = { inline_keyboard: [] };
  else if (replyMarkup) params.reply_markup = replyMarkup;
  return await api.editMessageText(params);
}

export async function editReplyMarkup(chatId, messageId, replyMarkup) {
  const params = { chat_id: chatId, message_id: messageId };
  if (replyMarkup === null) params.reply_markup = { inline_keyboard: [] };
  else if (replyMarkup) params.reply_markup = replyMarkup;
  return await api.editMessageReplyMarkup(params);
}

export async function answerCallback(call, text = "", showAlert = false) {
  if (!call?.id) return null;
  const params = { callback_query_id: call.id };
  if (text) params.text = toRtlText(text);
  if (showAlert) params.show_alert = true;
  return await api.answerCallbackQuery(params);
}

export function callbackMessage(call) {
  const message = call?.message;
  if (!message?.chat?.id) return null;
  return { chatId: message.chat.id, messageId: message.message_id };
}

export function parseIntOrNull(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!/^-?\d+$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) ? number : null;
}

export async function isSuperadmin(telegramId) {
  const settings = await loadSettings();
  return (settings.adminIds ?? []).includes(Number(telegramId));
}

export async function adminGroupIds(dbUser, telegramId) {
  const groups = await listAdminGroupsForUser(dbUser.id, await isSuperadmin(telegramId));
  return groups.map((group) => group.id);
}
