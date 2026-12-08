
import { api } from "sdk";

import { esc, rtlBlock, truncateCaption } from "../text.js";
import { decode, labels } from "./reminder_slots.js";
import { DateRange, formatRange } from "./schedule_window.js";

export function buildGroupAnnouncement(assignment) {
  const lines = ["📚 <b>تکلیف جدید</b>", "", `<b>عنوان:</b> ${esc(assignment.title)}`];
  if (assignment.description) {
    lines.push(`<b>توضیحات:</b> ${esc(assignment.description)}`);
  }
  lines.push(`📅 <b>بازه:</b> ${formatRange(windowOf(assignment))}`);
  const slots = decode(assignment.reminder_slots);
  if (slots.length > 0) {
    lines.push(`⏰ <b>یادآوری:</b> ${labels(slots)}`);
  }
  lines.push("");
  lines.push(
    "برای تحویل تکلیف، در چت خصوصی بات دستور <code>/send_assignment</code> را بفرستید و سپس عکس یا فایل را ارسال کنید.",
    "همچنین می‌توانید از دکمهٔ «Open» در تلگرام استفاده کنید.",
  );
  return rtlBlock(lines);
}

export async function broadcastAssignment(assignment, group) {
  let groupSent = false;
  try {
    await sendWithAttachment(
      group.chat_id,
      buildGroupAnnouncement(assignment),
      assignment.file_id,
      assignment.file_type,
    );
    groupSent = true;
  } catch {
    groupSent = false;
  }
  return { groupSent };
}

export async function sendWithAttachment(chatId, text, fileId, fileType) {
  // Telegram needs explicit HTML mode for assignment announcements
  if (fileId && fileType === "photo") {
    await api.sendPhoto({
      chat_id: chatId,
      photo: fileId,
      caption: truncateCaption(text),
      parse_mode: "HTML",
    });
  } else if (fileId && fileType === "document") {
    await api.sendDocument({
      chat_id: chatId,
      document: fileId,
      caption: truncateCaption(text),
      parse_mode: "HTML",
    });
  } else {
    await api.sendMessage({ chat_id: chatId, text, parse_mode: "HTML" });
  }
}

function windowOf(assignment) {
  return new DateRange(assignment.starts_on, assignment.ends_on);
}
