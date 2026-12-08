
import { getSetting } from "../config.js";
import { t } from "../services/locale.js";
import { SLOT_ORDER, SLOTS } from "../services/reminder_slots.js";
import { daysInMonth } from "../services/schedule_window.js";
import { texts } from "./texts.js";

export async function getWebappUrl() {
  const url = String((await getSetting("webapp_url")) ?? "").trim();
  if (!url) return null;
  // Telegram only accepts secure web links for Mini App buttons
  if (!url.startsWith("https://")) return null;
  return url;
}

export async function webappOpenKeyboard() {
  const url = await getWebappUrl();
  if (!url) return null;
  return {
    inline_keyboard: [[{ text: texts.BTN_OPEN_APP, web_app: { url } }]],
  };
}

export function confirmKeyboard() {
  return {
    inline_keyboard: [
      [{ text: texts.BTN_PUBLISH_ALL, callback_data: "assign:publish" }],
      [{ text: texts.BTN_CANCEL, callback_data: "assign:cancel" }],
    ],
  };
}

export function deleteConfirmKeyboard() {
  return {
    inline_keyboard: [
      [{ text: texts.BTN_DELETE_CONFIRM, callback_data: "delok:go" }],
      [{ text: texts.BTN_CANCEL, callback_data: "del:cancel" }],
    ],
  };
}

export function groupsKeyboard(groups) {
  return {
    inline_keyboard: groups.map(([groupId, title]) => [
      { text: title, callback_data: `grp:${groupId}` },
    ]),
  };
}

export function monthsKeyboard() {
  const buttons = [];
  for (let month = 1; month <= 12; month += 1) {
    buttons.push({ text: texts.monthName(month), callback_data: `mon:${month}` });
  }
  const rows = [];
  for (let index = 0; index < buttons.length; index += 3) rows.push(buttons.slice(index, index + 3));
  return { inline_keyboard: rows };
}

export function daysKeyboard(year, month, prefix, minDay = 1) {
  const total = daysInMonth(year, month);
  const buttons = [];
  for (let day = minDay; day <= total; day += 1) {
    buttons.push({ text: String(day), callback_data: `${prefix}:${day}` });
  }
  const rows = [];
  for (let index = 0; index < buttons.length; index += 7) rows.push(buttons.slice(index, index + 7));
  return { inline_keyboard: rows };
}

export function slotsKeyboard(selected = []) {
  const chosen = new Set(selected ?? []);
  const rows = SLOT_ORDER.map((key) => {
    const mark = chosen.has(key) ? "[x]" : "[ ]";
    const label = texts.slotLabel(key);
    return [{ text: `${mark} ${label} (${SLOTS[key].hour}:00)`, callback_data: `slot:${key}` }];
  });
  rows.push([{ text: texts.BTN_CONFIRM_SLOTS, callback_data: "slot:done" }]);
  return { inline_keyboard: rows };
}

export function quizKeyboard(submissionId, options, orderIndex = 0) {
  return {
    inline_keyboard: options.map((option, index) => [
      { text: option, callback_data: `quiz:${submissionId}:${orderIndex}:${index}` },
    ]),
  };
}

export function skipExamKeyboard(submissionId) {
  return {
    inline_keyboard: [[{ text: texts.BTN_SKIP_EXAM, callback_data: `nosq:${submissionId}` }]],
  };
}

export function examCountKeyboard(submissionId, counts) {
  const rows = counts.map((count) => [
    { text: texts.btnQuestionCount(count), callback_data: `exq:${submissionId}:${count}` },
  ]);
  rows.push(skipExamKeyboard(submissionId).inline_keyboard[0]);
  rows.push([{ text: texts.BTN_FIX, callback_data: `rej:${submissionId}` }]);
  return { inline_keyboard: rows };
}

export function examLevelKeyboard(submissionId, count, levels) {
  const rows = levels.map((level) => [
    { text: texts.levelLabel(level), callback_data: `exl:${submissionId}:${count}:${level}` },
  ]);
  rows.push(skipExamKeyboard(submissionId).inline_keyboard[0]);
  rows.push([{ text: texts.BTN_FIX, callback_data: `rej:${submissionId}` }]);
  return { inline_keyboard: rows };
}

export function sendPickKeyboard(items) {
  const rows = items.map(([number, assignmentId, label]) => [
    { text: `${number}. ${label}`, callback_data: `send:${assignmentId}` },
  ]);
  rows.push([{ text: texts.BTN_CANCEL, callback_data: "send:cancel" }]);
  return { inline_keyboard: rows };
}

// Assignment deletion is permanent and applies to every member
export function deleteMenuKeyboard({ hasApproved }) {
  const rows = [[{ text: texts.BTN_PICK_MANUAL, callback_data: "del:manual" }]];
  if (hasApproved) {
    rows.push([{ text: texts.BTN_DELETE_APPROVED, callback_data: "del:approved" }]);
  }
  rows.push([{ text: texts.BTN_DELETE_ALL, callback_data: "del:all" }]);
  rows.push([{ text: texts.BTN_CANCEL, callback_data: "del:cancel" }]);
  return { inline_keyboard: rows };
}

export function deletePickKeyboard(items, selected = []) {
  const chosen = new Set(selected ?? []);
  const rows = items.map(([assignmentId, title]) => [
    {
      text: `${chosen.has(assignmentId) ? "[x]" : "[ ]"} ${title}`,
      callback_data: `delpick:${assignmentId}`,
    },
  ]);
  rows.push([{ text: texts.BTN_DELETE_SELECTED, callback_data: "delpick:done" }]);
  rows.push([{ text: texts.BTN_CANCEL, callback_data: "del:cancel" }]);
  return { inline_keyboard: rows };
}

export function confirmUnderstoodKeyboard(submissionId) {
  return {
    inline_keyboard: [
      [{ text: texts.BTN_GOT_IT, callback_data: `ack:${submissionId}` }],
      skipExamKeyboard(submissionId).inline_keyboard[0],
      [{ text: texts.BTN_FIX, callback_data: `rej:${submissionId}` }],
    ],
  };
}

export function reviewKeyboard(submissionId) {
  return {
    inline_keyboard: [
      [
        { text: texts.BTN_APPROVE, callback_data: `rev:ok:${submissionId}` },
        { text: texts.BTN_NEEDS_FIX, callback_data: `rev:fix:${submissionId}` },
      ],
    ],
  };
}

export function reviewGroupsKeyboard(items) {
  return {
    inline_keyboard: items.map(([groupId, title, pending]) => [
      {
        text: texts.reviewGroupButtonLabel(title, pending),
        callback_data: `revgrp:${groupId}`,
      },
    ]),
  };
}

export function reviewGroupBackKeyboard() {
  return {
    inline_keyboard: [[{ text: texts.BTN_REVIEW_BACK, callback_data: "revgrp:menu" }]],
  };
}

export function langKeyboard() {
  return {
    inline_keyboard: [
      [{ text: texts.BTN_PERSIAN, callback_data: "lang:fa" }],
      [{ text: texts.BTN_ENGLISH, callback_data: "lang:en" }],
    ],
  };
}

export function vocabGradeKeyboard(cardId, grades, locale = "fa") {
  return {
    inline_keyboard: [
      [
        { text: t(locale, "vocab_grade_again"), callback_data: `vocab_g:${cardId}:${grades.again}` },
        { text: t(locale, "vocab_grade_hard"), callback_data: `vocab_g:${cardId}:${grades.hard}` },
      ],
      [
        { text: t(locale, "vocab_grade_good"), callback_data: `vocab_g:${cardId}:${grades.good}` },
        { text: t(locale, "vocab_grade_easy"), callback_data: `vocab_g:${cardId}:${grades.easy}` },
      ],
    ],
  };
}

export function vocabConfirmKeyboard(submissionId, locale = "fa") {
  return {
    inline_keyboard: [
      [
        { text: t(locale, "vocab_suggestion_add"), callback_data: `vocab_add:${submissionId}` },
        { text: t(locale, "vocab_suggestion_skip"), callback_data: `vocab_no:${submissionId}` },
      ],
    ],
  };
}

export function vocabShowKeyboard(submissionId, locale = "fa") {
  return {
    inline_keyboard: [
      [{ text: t(locale, "vocab_show_button"), callback_data: `vocab_show:${submissionId}` }],
    ],
  };
}

export function candidateMembersKeyboard(items) {
  return {
    inline_keyboard: items.map(([userId, label]) => [
      { text: label, callback_data: `memadd:${userId}` },
    ]),
  };
}

export function groupMembersKeyboard(items) {
  return {
    inline_keyboard: items.map(([userId, label]) => [
      { text: label, callback_data: `mempick:${userId}` },
    ]),
  };
}

export function memberRoleKeyboard(userId) {
  return {
    inline_keyboard: [
      [
        { text: texts.BTN_TEACHER, callback_data: `memrole:admin:${userId}` },
        { text: texts.BTN_STUDENT, callback_data: `memrole:member:${userId}` },
      ],
    ],
  };
}

export function teacherGroupsKeyboard(items) {
  return {
    inline_keyboard: items.map(([groupId, label]) => [
      { text: label, callback_data: `admgrp:${groupId}` },
    ]),
  };
}

export function groupTeachersKeyboard(groupId, items) {
  return {
    inline_keyboard: [
      ...items.map((item) =>
        item.role === "owner"
          ? [
              {
                text: texts.adminsRemoveOwnerLabel(item.label),
                callback_data: `memdemote:${groupId}:${item.telegramId}`,
              },
            ]
          : [
              { text: texts.adminsDemoteLabel(item.label), callback_data: `memdemote:${groupId}:${item.telegramId}` },
              {
                text: texts.adminsMakeOwnerLabel(item.label),
                callback_data: `memowner:${groupId}:${item.telegramId}`,
              },
            ],
      ),
      [{ text: texts.ADMINS_PROMOTE_MORE_LABEL, callback_data: `admpromote:${groupId}` }],
      [{ text: texts.ADMINS_BACK_LABEL, callback_data: "admback" }],
    ],
  };
}

export function adminsReadOnlyKeyboard() {
  return {
    inline_keyboard: [[{ text: texts.ADMINS_BACK_LABEL, callback_data: "admback" }]],
  };
}

export function groupStudentsKeyboard(groupId, items) {
  return {
    inline_keyboard: [
      ...items.map(([telegramId, label]) => [
        { text: label, callback_data: `mempromote:${groupId}:${telegramId}` },
      ]),
      [{ text: texts.ADMINS_BACK_LABEL, callback_data: "admback" }],
    ],
  };
}

export function adminsBackKeyboard() {
  return {
    inline_keyboard: [[{ text: texts.ADMINS_BACK_LABEL, callback_data: "admback" }]],
  };
}

export function deadGroupsKeyboard(items) {
  return {
    inline_keyboard: items.map(([groupId, label]) => [
      { text: texts.adminsPurgeLabel(label), callback_data: `syncpurge:${groupId}` },
    ]),
  };
}

export function syncPurgeConfirmKeyboard(groupId) {
  return {
    inline_keyboard: [
      [
        { text: texts.SYNC_PURGE_CONFIRM_LABEL, callback_data: `syncpurgeok:${groupId}` },
        { text: texts.SYNC_PURGE_CANCEL_LABEL, callback_data: "syncpurgecancel" },
      ],
    ],
  };
}
