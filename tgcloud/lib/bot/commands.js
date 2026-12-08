// Serverless setup runs lazily because no startup script exists

import { api } from "sdk";

import { getSetting, loadSettings, setSetting } from "../config.js";
import { listTeacherUserIds } from "../repo/members.js";
import { getWebappUrl } from "./keyboards.js";

export const BOT_SETUP_KEY = "bot_setup_done";

const SHARED_PRIVATE_COMMANDS = [
  { command: "send_assignment", description: "انتخاب تکلیف و ارسال فایل" },
  { command: "vocab", description: "نمایش فهرست واژگان" },
  { command: "vocab_review", description: "مرور فاصله‌دار واژگان" },
  { command: "vocab_add", description: "افزودن واژهٔ دستی" },
  { command: "vocab_del", description: "حذف واژه" },
  { command: "lang", description: "تغییر زبان رابط" },
  { command: "whoami", description: "نمایش شناسه‌های کاربر و چت" },
  { command: "cancel", description: "لغو عملیات فعال" },
  { command: "help", description: "کارکرد دستورها" },
];

export const MEMBER_COMMANDS = [
  { command: "today", description: "نمایش تکالیف فعال و وضعیت تحویل" },
  { command: "mytasks", description: "نمایش وضعیت تکالیف من" },
  ...SHARED_PRIVATE_COMMANDS,
];

export const TEACHER_COMMANDS = [
  { command: "new_assign", description: "ساخت و انتشار تکلیف" },
  { command: "review", description: "بررسی و تأیید یا برگشت تکالیف" },
  { command: "admins", description: "مدیریت معلم‌های گروه" },
  { command: "sync", description: "بررسی گروه‌ها و اعضای آن‌ها" },
  { command: "del", description: "حذف تکالیف برای همهٔ اعضا" },
  { command: "status", description: "نمایش وضعیت گروه‌ها" },
  ...SHARED_PRIVATE_COMMANDS,
];

export const GROUP_COMMANDS = [
  { command: "setup", description: "ثبت و فعال‌کردن گروه" },
  { command: "add_member", description: "افزودن عضو به گروه" },
  { command: "remove_member", description: "لغو دسترسی عضو" },
  { command: "set_role", description: "تغییر نقش عضو" },
  { command: "members", description: "نمایش اعضای ثبت‌شده" },
  { command: "sync", description: "بررسی اعضای گروه با تلگرام" },
  { command: "forget_group", description: "غیرفعال‌کردن گروه و لغو یادآورها" },
  { command: "delete_group", description: "پاک‌کردن کامل گروه و سوابقش" },
  { command: "help", description: "کارکرد دستورها" },
];

export const MENU_BUTTON_TEXT = "Open";

// Command scopes fail independently so menu setup cannot block the bot
export async function setupBotCommands() {
  const targets = [
    ["private", MEMBER_COMMANDS, { type: "all_private_chats" }],
    ["groups", GROUP_COMMANDS, { type: "all_group_chats" }],
    ["group_admins", GROUP_COMMANDS, { type: "all_chat_administrators" }],
  ];

  const results = [];
  for (const [label, commands, scope] of targets) {
    try {
      await api.setMyCommands({ commands, scope });
      results.push({ scope: label, ok: true });
    } catch (error) {
      console.error(`failed to set commands for scope=${label}`, error);
      results.push({ scope: label, ok: false });
    }
  }

  for (const telegramId of await teacherChatIds()) {
    try {
      await api.setMyCommands({
        commands: TEACHER_COMMANDS,
        scope: { type: "chat", chat_id: telegramId },
      });
      results.push({ scope: `teacher:${telegramId}`, ok: true });
    } catch (error) {
      console.warn(`could not set teacher commands for ${telegramId}`, error);
      results.push({ scope: `teacher:${telegramId}`, ok: false });
    }
  }

  return results;
}

// Every group teacher needs the teacher menu in private chat
export async function teacherChatIds() {
  const settings = await loadSettings();
  const ids = new Set((settings.adminIds ?? []).map(Number));
  for (const telegramId of await listTeacherUserIds()) ids.add(Number(telegramId));
  return [...ids].filter((id) => Number.isFinite(id)).sort((left, right) => left - right);
}

// The Mini App button is registered only when a secure URL exists
export async function setupMenuButton() {
  const url = await getWebappUrl();
  if (!url) {
    console.info("mini app menu button skipped: webapp_url is not set");
    return { set: false, url: null };
  }

  try {
    await api.setChatMenuButton({
      menu_button: {
        type: "web_app",
        text: MENU_BUTTON_TEXT,
        web_app: { url },
      },
    });
  } catch (error) {
    console.error("failed to set the mini app menu button", error);
    return { set: false, url };
  }
  console.info("mini app menu button set", { url });
  return { set: true, url };
}

export async function setupBot() {
  const commands = await setupBotCommands();
  const menu = await setupMenuButton();
  return { commands, menu };
}

// The stored fingerprint refreshes commands and the Mini App button after relevant changes
export async function ensureBotSetup({ force = false } = {}) {
  const fingerprint = await commandFingerprint();
  if (!force) {
    const done = await getSetting(BOT_SETUP_KEY);
    if (done === fingerprint) {
      return { ran: false, commands: [], menu: null };
    }
  }

  const result = await setupBot();
  const registered = (result.commands ?? []).some((item) => item.ok);
  await setSetting(BOT_SETUP_KEY, registered ? fingerprint : "false");
  return { ran: true, ...result };
}

// Teacher membership is part of the fingerprint so new teachers receive their menu
async function commandFingerprint() {
  const payload = JSON.stringify([
    MEMBER_COMMANDS,
    GROUP_COMMANDS,
    TEACHER_COMMANDS,
    MENU_BUTTON_TEXT,
    await teacherChatIds(),
  ]);
  let hash = 0;
  for (let index = 0; index < payload.length; index += 1) {
    hash = (hash * 31 + payload.charCodeAt(index)) | 0;
  }
  return String(hash);
}
