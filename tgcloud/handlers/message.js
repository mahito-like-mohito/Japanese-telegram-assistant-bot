// Assignment handling stays last because its catch all consumes files

import { api } from "sdk";

import { loadSettings } from "../lib/config.js";
import { AUDIT_ACTIONS, logAudit } from "../lib/repo/audit.js";
import { getHidersOfAssignment } from "../lib/repo/hides.js";
import { recordGroupMessage, recentGroupPosters } from "../lib/repo/group_messages.js";
import {
  getActiveAssignmentsForUser,
  getAssignment,
  listAssignmentsForGroups,
} from "../lib/repo/assignments.js";
import {
  getGroup,
  getGroupByChatId,
  getOrCreateGroup,
  listAdminGroupsForUser,
  reactivateGroup,
} from "../lib/repo/groups.js";
import {
  addMemberWithStatus,
  ensureMemberRole,
  getGroupMembers,
  getGroupMembersWithUsers,
  getGroupStudents,
  getMember,
  getUserGroups,
  isTeacherOfAnyGroup,
} from "../lib/repo/members.js";
import { createReview } from "../lib/repo/reviews.js";
import {
  createSubmission,
  getStatusesForUser,
  getSubmissionFor,
  getSubmittedUserIds,
  replaceSubmissionContent,
} from "../lib/repo/submissions.js";
import {
  countDue,
  deleteVocab,
  listDue,
  listVocab,
  upsertVocab,
} from "../lib/repo/vocab.js";
import { utcnow } from "../lib/services/assignments.js";
import { summarizeSubmission } from "../lib/services/ai_feedback.js";
import { buildScope } from "../lib/services/deletion.js";
import { localeLines, normalize, t } from "../lib/services/locale.js";
import { forgetGroup, purgeGroup, revokeMemberAccess } from "../lib/services/membership.js";
import { syncGroup, sweepTeacherGroups } from "../lib/services/membership_sync.js";
import { decode, labels } from "../lib/services/reminder_slots.js";
import {
  changeRole,
  isGlobalAdminUser,
  isTeacherRole,
  OWNER,
  parseRole,
  roleLabel,
} from "../lib/services/roles.js";
import { ensureGroupOwner, teacherGroups } from "../lib/services/teachers.js";
import { DateRange, formatRange } from "../lib/services/schedule_window.js";
import { PENDING, isOccupied, labelFor, sortKey } from "../lib/services/submission_status.js";
import {
  buildAttachmentCaption,
  sendAssignmentFileToChat,
  sendSubmissionReport,
} from "../lib/services/submission_report.js";
import { detectMimeType } from "../lib/services/submission_file.js";
import { extractVocab } from "../lib/services/vocab_extract.js";
import { buildAiProvider } from "../lib/services/webapp_intake.js";
import {
  claimFirstGuide,
  getOrCreateUser,
  getUserByTelegramId,
  getUserByUsername,
} from "../lib/users.js";
import { esc } from "../lib/text.js";

import { currentLocale, fill, setTextsLocale, texts } from "../lib/bot/texts.js";
import * as keyboards from "../lib/bot/keyboards.js";
import {
  AssignmentState,
  DeletionState,
  SubmissionState,
  clearState,
  getState,
  setState,
} from "../lib/bot/state.js";
import { deleteMenu } from "../lib/bot/deletion.js";
import { groupMenu, pendingCounts, sendGroupQueue } from "../lib/bot/review.js";
import { sendVocabReviewCard } from "../lib/bot/vocab.js";
import { runDueWork } from "../lib/bot/tick.js";
import { ensureBotSetup } from "../lib/bot/commands.js";
import {
  assignmentIdFromStart,
  isChatAdmin,
  isGroupChat,
  isPrivateChat,
  isSuperadmin,
  parseCommand,
  repliedAuthor,
  repliedMessage,
  sendText,
  startsWithSlash,
} from "../lib/bot/_helpers.js";

export default async function (message, ctx) {
  try {
    return await handleMessage(message, ctx);
  } catch (error) {
    // Handler failures are reported so users are not left without feedback
    console.error("message handler failed", error);
    try {
      const chatId = message?.chat?.id;
      if (chatId) await sendText(chatId, [texts.SOMETHING_WENT_WRONG]);
    } catch {
    }
    return null;
  } finally {
    // Every new message runs due work because serverless has no timer
    await runDueWork();
  }
}

async function handleMessage(message, ctx) {
  if (!message?.chat) return;
  const from = message.from;
  if (!from?.id) return;

  const chatId = message.chat.id;
  const dbUser = await getOrCreateUser(from.id, from.username ?? null, from.first_name ?? null);
  const settings = await loadSettings();
  // Saved locale wins over Telegram language while defaults only guide new users
  dbUser.locale = localeOf(dbUser, from.language_code, settings.default_locale);
  setTextsLocale(dbUser.locale);
  const isAdmin = (settings.adminIds ?? []).includes(Number(from.id));
  const command = parseCommand(message.text);

  // Recent speakers are stored because the platform does not deliver reply metadata
  if (isGroupChat(message.chat) && !from.is_bot) {
    try {
      await recordGroupMessage({
        chatId,
        messageId: message.message_id ?? null,
        threadId: message.message_thread_id ?? null,
        userId: from.id,
        username: from.username ?? null,
      });
    } catch (error) {
      console.error("could not record the group message", chatId, error);
    }
  }

  if (command) {
    if (command.name === "start") {
      return await cmdStart(chatId, message, isAdmin, dbUser, command.args);
    }
    if (command.name === "help") return await cmdHelp(chatId, message, isAdmin, dbUser);
    if (command.name === "whoami") return await cmdWhoami(chatId, message, dbUser, isAdmin);
    if (command.name === "cancel") return await cmdCancel(chatId, from.id);
  }

  if (isPrivateChat(message.chat)) {
    if (command?.name === "today") return await cmdToday(chatId, dbUser);
    if (command?.name === "mytasks") return await cmdMytasks(chatId, dbUser);
    if (command?.name === "status") return await cmdStatus(chatId, dbUser);

    if (command?.name === "del") return await cmdDel(chatId, dbUser, from.id);

    if (command?.name === "review") return await cmdReview(chatId, dbUser, from.id);

    if (command?.name === "admins") return await cmdAdmins(chatId, dbUser, isAdmin);

    if (command?.name === "sync") return await cmdSyncGroups(chatId, dbUser, isAdmin);

    if (command?.name === "new_assign") {
      return await cmdNewAssign(chatId, dbUser, from.id, isAdmin);
    }
    const state = await getState(chatId, from.id);
    const stateName = state?.state ?? null;
    const data = state?.payload ?? {};
    if (await handleAssignmentWizard(chatId, from.id, message, stateName, data, command)) return;

    if (command?.name === "lang") return await cmdLang(chatId, dbUser);
    if (command?.name === "vocab_add") return await cmdVocabAdd(chatId, dbUser, command);
    if (command?.name === "vocab" || command?.name === "vocab_list") {
      return await cmdVocabList(chatId, dbUser);
    }
    if (command?.name === "vocab_review") return await cmdVocabReview(chatId, dbUser);
    if (command?.name === "vocab_del") return await cmdVocabDel(chatId, dbUser, command);
    const shortcut = /^\/del_vocab_(\d+)$/.exec(String(message.text ?? "").trim());
    if (shortcut) return await cmdDelVocabShortcut(chatId, dbUser, Number(shortcut[1]));

    if (command?.name === "send_assignment") return await cmdSendAssignment(chatId, dbUser, from.id);
    if (await handleSubmissionIntake(chatId, from.id, message, dbUser, stateName, data)) return;
    return;
  }

  if (!isGroupChat(message.chat)) return;

  if (!command) return;
  if (!(await isChatAdmin(chatId, from.id, isAdmin))) return;
  if (command.name === "setup") return await cmdSetup(chatId, message, dbUser);

  // Inactive groups remain inactive until setup runs again
  const group = await getGroupByChatId(chatId);
  if (group && !group.is_active) {
    await sendText(chatId, texts.GROUP_INACTIVE_LINES);
    return;
  }

  if (command.name === "add_member") return await cmdAddMember(chatId, message, command);
  if (command.name === "set_role") return await cmdSetRole(chatId, message, dbUser, command);
  if (command.name === "members") return await cmdMembers(chatId);
  if (command.name === "remove_member") return await cmdRemoveMember(chatId, message, command);
  if (command.name === "forget_group") return await cmdForgetGroup(chatId, message);
  if (command.name === "delete_group") return await cmdDeleteGroup(chatId, message, command);
  if (command.name === "sync") return await cmdSync(chatId);
}

async function deliverAssignmentFromStart(chatId, dbUser, assignmentId) {
  const assignment = assignmentId ? await getAssignment(assignmentId) : null;
  if (!assignment || !assignment.file_id) {
    await sendText(chatId, texts.ASSIGNMENT_START_UNAVAILABLE_LINES);
    return { delivered: false, reason: "unavailable" };
  }

  const group = await getGroup(assignment.group_id);
  if (!group || !group.is_active) {
    await sendText(chatId, texts.ASSIGNMENT_START_UNAVAILABLE_LINES);
    return { delivered: false, reason: "unavailable" };
  }

  // Access comes from current membership while global admins can manage every group
  const member = await getMember(group.id, dbUser.id);
  const settings = await loadSettings();
  const isGlobalAdmin = (settings.adminIds ?? []).includes(Number(dbUser.telegram_id));
  if (!member && !isGlobalAdmin) {
    await sendText(chatId, texts.ASSIGNMENT_START_UNAVAILABLE_LINES);
    return { delivered: false, reason: "forbidden" };
  }

  // Hidden assignments stay inaccessible through old deep links
  if (member?.role === "member") {
    const hiddenBy = await getHidersOfAssignment(assignment.id);
    if (hiddenBy.has(dbUser.id)) {
      await sendText(chatId, texts.ASSIGNMENT_START_UNAVAILABLE_LINES);
      return { delivered: false, reason: "hidden" };
    }
  }

  try {
    const caption = buildAttachmentCaption(assignment, group, localeOf(dbUser));
    const message = await sendAssignmentFileToChat(chatId, assignment, caption);
    return {
      delivered: true,
      assignment_id: assignment.id,
      file_type: assignment.file_type,
      message_id: message?.message_id ?? null,
    };
  } catch (error) {
    console.error("could not send the assignment from /start", assignment.id, error);
    await sendText(chatId, texts.ASSIGNMENT_START_FAILED_LINES);
    return { delivered: false, reason: "send_failed" };
  }
}

async function cmdStart(chatId, message, isAdmin, dbUser, startArgs = "") {
  // Setup failures do not break the start response
  try {
    await ensureBotSetup();
  } catch (error) {
    console.error("bot setup failed", error);
  }

  if (isGroupChat(message.chat)) {
    await sendText(chatId, texts.START_GROUP_LINES);
    return;
  }

  // Assignment deep links send only the requested assignment and never the guide
  const payload = String(startArgs ?? "").trim();
  if (payload) {
    return await deliverAssignmentFromStart(chatId, dbUser, assignmentIdFromStart(payload));
  }

  // Teacher commands apply to every group teacher and not only global admins
  const isTeacher = isAdmin || (await isTeacherOfAnyGroup(dbUser.id));
  const firstGuide = await claimFirstGuide(dbUser.id);
  const lines = firstGuide ? texts.startLines(isTeacher) : texts.START_AGAIN_LINES;
  await sendText(chatId, lines, await keyboards.webappOpenKeyboard());
}

async function cmdHelp(chatId, message, isAdmin, dbUser) {
  if (isPrivateChat(message.chat)) {
    const isTeacher = isAdmin || (await isTeacherOfAnyGroup(dbUser.id));
    await sendText(chatId, texts.helpPrivateLines(isTeacher), await keyboards.webappOpenKeyboard());
    return;
  }
  await sendText(chatId, texts.HELP_GROUP_LINES);
}

async function cmdWhoami(chatId, message, dbUser, isAdmin) {
  await sendText(
    chatId,
    texts.whoamiLines(
      message.from?.id ?? null,
      message.chat.id,
      message.chat.type ?? "private",
      dbUser.id,
      isAdmin,
    ),
  );
}

async function cmdCancel(chatId, userId) {
  const state = await getState(chatId, userId);
  if (!state) {
    await sendText(chatId, texts.CANCEL_NOTHING_LINES);
    return;
  }
  await clearState(chatId, userId);
  await sendText(chatId, texts.CANCELLED_LINES);
}

function groupAssignments(items) {
  const groups = new Map();
  for (const item of items) {
    const key = item.group_id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

async function groupHeading(groupId) {
  const group = await getGroup(groupId);
  return `<b>${esc(group?.title || texts.groupFallbackTitle(groupId))}</b>`;
}

async function cmdToday(chatId, dbUser) {
  const assignments = await getActiveAssignmentsForUser(dbUser.id, utcnow());
  if (assignments.length === 0) {
    await sendText(chatId, await emptyAssignmentsLines(dbUser));
    return;
  }

  const statuses = await getStatusesForUser(
    dbUser.id,
    assignments.map((assignment) => assignment.id),
  );
  const ordered = sortAssignments(assignments, statuses);

  const lines = [texts.TODAY_HEADER, ""];
  let index = 0;
  for (const [groupId, groupItems] of groupAssignments(ordered)) {
    lines.push(await groupHeading(groupId));
    lines.push("");
    for (const assignment of groupItems) {
      index += 1;
      const status = statuses[assignment.id] ?? null;
      const loc = localeOf(dbUser);
      lines.push(`${index}. <b>${esc(assignment.title)}</b>`);
      if (assignment.description) lines.push(`   ${esc(assignment.description)}`);
      lines.push(fill(texts.TODAY_RANGE_LINE, { range: formatRange(windowOf(assignment), loc) }));
      const slots = decode(assignment.reminder_slots);
      if (slots.length > 0) lines.push(fill(texts.TODAY_SLOTS_LINE, { slots: labels(slots, loc) }));
      lines.push(fill(texts.TODAY_STATUS_LINE, { status: labelFor(status, loc) }));
      lines.push("");
    }
  }
  lines.push(texts.TODAY_FOOTER);
  await sendText(chatId, lines);
}

async function cmdMytasks(chatId, dbUser) {
  const assignments = await getActiveAssignmentsForUser(dbUser.id, utcnow());
  if (assignments.length === 0) {
    await sendText(chatId, await emptyAssignmentsLines(dbUser));
    return;
  }

  const statuses = await getStatusesForUser(
    dbUser.id,
    assignments.map((assignment) => assignment.id),
  );
  const ordered = sortAssignments(assignments, statuses);

  const lines = [texts.MYTASKS_HEADER, ""];
  for (const [groupId, groupItems] of groupAssignments(ordered)) {
    lines.push(await groupHeading(groupId));
    for (const assignment of groupItems) {
      const status = statuses[assignment.id] ?? null;
      lines.push(`• ${esc(assignment.title)} — ${labelFor(status, localeOf(dbUser))}`);
    }
    lines.push("");
  }
  await sendText(chatId, lines);
}

async function cmdStatus(chatId, dbUser) {
  const memberships = await getUserGroups(dbUser.id);
  if (memberships.length === 0) {
    await sendText(chatId, texts.NO_GROUP_MEMBERSHIP_LINES);
    return;
  }

  const now = utcnow();
  const assignments = await getActiveAssignmentsForUser(dbUser.id, now);
  const lines = [texts.GROUP_STATUS_HEADER, ""];

  for (const membership of memberships) {
    const group = await getGroup(membership.group_id);
    if (!group) continue;
    const students = await getGroupStudents(group.id);
    // Teachers see group assignments while students see only their own
    const groupAssignments = isTeacherRole(membership.role)
      ? (await listAssignmentsForGroups([group.id])).filter((item) => item.due_at >= now)
      : assignments.filter((item) => item.group_id === group.id);

    lines.push(`<b>${esc(group.title || group.chat_id)}</b>`);
    lines.push(fill(texts.GROUP_MEMBERS_LINE, { count: students.length }));

    if (groupAssignments.length === 0) {
      lines.push(`   ${texts.GROUP_NO_ACTIVE_ASSIGNMENT}`);
    } else {
      for (const assignment of groupAssignments) {
        const submitted = await getSubmittedUserIds(assignment.id);
        const hidden = await getHidersOfAssignment(assignment.id);
        // Hidden assignments are excluded from student progress counts
        const expected = students.filter((member) => !hidden.has(member.user_id)).length;
        const done = [...submitted].filter((userId) => !hidden.has(userId)).length;
        lines.push(
          fill(texts.GROUP_SUBMITTED_LINE, {
            title: esc(assignment.title),
            done,
            expected,
          }),
        );
      }
    }
    lines.push("");
  }

  await sendText(chatId, lines);
}

async function cmdDel(chatId, dbUser, telegramId) {
  // Only teachers can delete assignments for every member
  const scope = await buildScope(dbUser, telegramId);
  if (!scope.canDeleteForAll) {
    await sendText(chatId, texts.DELETE_ALL_ONLY_TEACHERS);
    return;
  }
  if (scope.items.length === 0) {
    await sendText(chatId, texts.NOTHING_TO_DELETE);
    return;
  }

  await setState(chatId, telegramId, DeletionState.MENU, { selected: [] });

  const menu = deleteMenu(scope);
  await sendText(chatId, menu.lines, menu.keyboard);
}

async function cmdReview(chatId, dbUser, telegramId) {
  const groups = await listAdminGroupsForUser(dbUser.id, await isSuperadmin(telegramId));
  if (groups.length === 0) {
    await sendText(chatId, texts.NO_REVIEW_ACCESS_LINES);
    return;
  }

  const counts = await pendingCounts(groups);
  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  if (total === 0) {
    await sendText(chatId, texts.NO_PENDING_REVIEW_LINES);
    return;
  }

  if (groups.length === 1) {
    const group = groups[0];
    await sendGroupQueue(chatId, group, counts.get(group.id) ?? 0);
    return;
  }

  const menu = groupMenu(groups, counts);
  await sendText(chatId, menu.lines, menu.keyboard);
}

async function cmdNewAssign(chatId, dbUser, telegramId, isAdmin) {
  const teacher = isAdmin || (await listAdminGroupsForUser(dbUser.id)).length > 0;
  if (!teacher) {
    await sendText(chatId, texts.NEW_ASSIGN_DENIED_LINES);
    return;
  }

  const groups = await listAdminGroupsForUser(dbUser.id, await isSuperadmin(telegramId));
  if (groups.length === 0) {
    await sendText(chatId, texts.NO_ADMIN_GROUP_LINES);
    return;
  }

  await clearState(chatId, telegramId);

  if (groups.length === 1) {
    const group = groups[0];
    await setState(chatId, telegramId, AssignmentState.TITLE, {
      group_id: group.id,
      group_timezone: group.timezone,
    });
    await sendText(chatId, texts.groupChosenLines(group.title));
    return;
  }

  await setState(chatId, telegramId, AssignmentState.GROUP);
  await sendText(
    chatId,
    texts.CHOOSE_GROUP_LINES,
    keyboards.groupsKeyboard(
      groups.map((group) => [group.id, group.title || texts.groupFallbackTitle(group.id)]),
    ),
  );
}

async function handleAssignmentWizard(chatId, userId, message, stateName, data, command) {
  if (stateName === AssignmentState.TITLE) {
    if (typeof message.text !== "string" || message.text.length === 0) return false;
    if (startsWithSlash(message.text)) {
      await sendText(chatId, texts.TITLE_IS_COMMAND_LINES);
      return true;
    }
    await setState(chatId, userId, AssignmentState.DESCRIPTION, { title: message.text.trim() });
    await sendText(chatId, texts.ASK_DESCRIPTION_LINES);
    return true;
  }

  if (stateName === AssignmentState.DESCRIPTION) {
    if (typeof message.text !== "string" || message.text.length === 0) return false;
    if (command?.name === "skip") {
      await setState(chatId, userId, AssignmentState.FILE);
      await sendText(chatId, texts.ASK_FILE_LINES);
      return true;
    }
    if (startsWithSlash(message.text)) {
      await sendText(chatId, texts.DESCRIPTION_IS_COMMAND_LINES);
      return true;
    }
    await setState(chatId, userId, AssignmentState.FILE, { description: message.text.trim() });
    await sendText(chatId, texts.ASK_FILE_LINES);
    return true;
  }

  if (stateName === AssignmentState.FILE) {
    if (command?.name === "skip") {
      await askMonth(chatId, userId);
      return true;
    }
    const file = extractFile(message);
    if (file) {
      await setState(chatId, userId, AssignmentState.MONTH, {
        file_id: file.fileId,
        file_type: file.fileType,
      });
      await askMonth(chatId, userId);
      return true;
    }
    if (typeof message.text === "string" && message.text.length > 0 && !startsWithSlash(message.text)) {
      await sendText(chatId, texts.REMIND_FILE_STEP_LINES);
      return true;
    }
    return false;
  }

  return false;
}

async function askMonth(chatId, userId) {
  await setState(chatId, userId, AssignmentState.MONTH);
  await sendText(chatId, texts.ASK_MONTH_LINES, keyboards.monthsKeyboard());
}

function localeOf(dbUser, telegramLocale = null, fallback = "fa") {
  if (dbUser?.locale === "en" || dbUser?.locale === "fa") return dbUser.locale;
  const code = String(telegramLocale ?? "").trim().toLowerCase();
  if (code.startsWith("fa")) return "fa";
  if (code.startsWith("en")) return "en";
  return normalize(fallback);
}

async function cmdLang(chatId, dbUser) {
  await sendText(chatId, [t(localeOf(dbUser), "choose_lang")], keyboards.langKeyboard());
}

async function cmdVocabAdd(chatId, dbUser, command) {
  const loc = localeOf(dbUser);
  const raw = String(command.args ?? "").trim();
  if (!raw) {
    await sendText(chatId, localeLines(loc, "vocab_add_usage"));
    return;
  }

  const parts = raw.split("|").map((part) => part.trim());
  const word = parts[0] ?? "";
  const translation = parts[1] ?? "";
  const exampleEn = parts.length > 2 ? parts[2] : null;
  const exampleFa = parts.length > 3 ? parts[3] : null;

  if (!word || !translation) {
    await sendText(chatId, [t(loc, "vocab_word_translation_required")]);
    return;
  }

  try {
    const card = await upsertVocab(dbUser.id, word, translation, exampleEn, exampleFa);
    await sendText(chatId, [t(loc, "vocab_added", { word: esc(card.word_en) })]);
  } catch (error) {
    await sendText(chatId, [String(error?.message ?? error)]);
  }
}

async function cmdVocabList(chatId, dbUser) {
  const loc = localeOf(dbUser);
  const cards = await listVocab(dbUser.id, 20);
  const due = await countDue(dbUser.id);
  if (cards.length === 0) {
    await sendText(chatId, [t(loc, "vocab_empty")]);
    return;
  }

  const header = t(loc, "vocab_list_header", {
    title: esc(t(loc, "vocab_title")),
    count: cards.length,
    due,
  });
  const out = [header, ""];
  for (const card of cards) {
    out.push(...texts.vocabListItemLines(card.word_en, card.translation_fa, card.id));
  }
  out.push(...localeLines(loc, "vocab_list_footer"));
  await sendText(chatId, out);
}

async function cmdVocabReview(chatId, dbUser) {
  const loc = localeOf(dbUser);
  const cards = await listDue(dbUser.id, 1);
  if (cards.length === 0) {
    const all = await listVocab(dbUser.id, 1);
    if (all.length === 0) {
      await sendText(chatId, [t(loc, "vocab_empty")]);
      return;
    }
    await sendText(chatId, [t(loc, "vocab_review_empty")]);
    return;
  }
  await sendVocabReviewCard(chatId, cards[0], loc);
}

async function cmdVocabDel(chatId, dbUser, command) {
  const loc = localeOf(dbUser);
  const raw = String(command.args ?? "").trim();
  if (!/^\d+$/.test(raw)) {
    await sendText(chatId, [t(loc, "vocab_del_usage")]);
    return;
  }
  const ok = await deleteVocab(Number(raw), dbUser.id);
  await sendText(chatId, [ok ? t(loc, "vocab_deleted") : t(loc, "vocab_not_found")]);
}

async function cmdDelVocabShortcut(chatId, dbUser, cardId) {
  const loc = localeOf(dbUser);
  const ok = await deleteVocab(cardId, dbUser.id);
  await sendText(chatId, [ok ? t(loc, "vocab_deleted") : t(loc, "vocab_not_found")]);
}

async function cmdSendAssignment(chatId, dbUser, userId) {
  const assignments = await getActiveAssignmentsForUser(dbUser.id, utcnow());
  if (assignments.length === 0) {
    await sendText(chatId, texts.NO_ASSIGNMENT_TO_SEND_LINES);
    return;
  }

  const statuses = await getStatusesForUser(
    dbUser.id,
    assignments.map((assignment) => assignment.id),
  );

  const lines = texts.sendPickHeaderLines();
  const items = [];
  let number = 0;
  for (const assignment of assignments) {
    const status = statuses[assignment.id] ?? null;
    number += 1;
    lines.push(`${number}. ${esc(assignment.title)} — ${labelFor(status, localeOf(dbUser))}`);
    if (isOccupied(status)) continue;
    items.push([number, assignment.id, assignment.title]);
  }

  if (items.length === 0) {
    lines.push("", ...texts.ALL_ASSIGNMENTS_BUSY_LINES);
    await sendText(chatId, lines);
    return;
  }

  lines.push("", ...texts.PICK_ASSIGNMENT_HINT_LINES);
  await setState(chatId, userId, SubmissionState.WAITING_FILE, { assignment_id: null });
  await sendText(chatId, lines, keyboards.sendPickKeyboard(items));
}

async function handleSubmissionIntake(chatId, userId, message, dbUser, stateName, data) {
  const file = extractFile(message);

  if (stateName === SubmissionState.WAITING_FILE) {
    if (file) {
      const assignmentId = data.assignment_id;
      if (assignmentId === undefined || assignmentId === null) {
        await sendText(chatId, texts.PICK_ASSIGNMENT_FIRST_LINES);
        return true;
      }
      const activeAssignments = await getActiveAssignmentsForUser(dbUser.id, utcnow());
      const assignment = activeAssignments.find((item) => item.id === assignmentId);
      if (!assignment) {
        await clearState(chatId, userId);
        await sendText(chatId, texts.NO_ASSIGNMENT_TO_SEND_LINES);
        return true;
      }
      await clearState(chatId, userId);
      await storeAndProcess(chatId, dbUser, message, assignment);
      return true;
    }

    if (typeof message.text === "string" && message.text.length > 0 && !startsWithSlash(message.text)) {
      await sendText(chatId, texts.REMIND_SEND_FILE_LINES);
      return true;
    }
    return false;
  }

  if (file) {
    await receiveDirectSubmission(chatId, dbUser, message);
    return true;
  }
  return false;
}

async function receiveDirectSubmission(chatId, dbUser, message) {
  const assignments = await getActiveAssignmentsForUser(dbUser.id, utcnow());
  if (assignments.length === 0) {
    await sendText(chatId, texts.NO_ASSIGNMENT_TO_SUBMIT_LINES);
    return;
  }

  const statuses = await getStatusesForUser(
    dbUser.id,
    assignments.map((assignment) => assignment.id),
  );
  const open = assignments.filter((assignment) => !isOccupied(statuses[assignment.id] ?? null));

  if (open.length === 0) {
    await sendText(chatId, texts.ALL_ASSIGNMENTS_BUSY_TODAY_LINES);
    return;
  }
  if (open.length > 1) {
    await sendText(chatId, texts.MULTIPLE_OPEN_ASSIGNMENTS_LINES);
    return;
  }

  await storeAndProcess(chatId, dbUser, message, open[0]);
}

async function storeAndProcess(chatId, dbUser, message, assignment) {
  const now = utcnow();
  if (String(assignment.due_at) < now) {
    await sendText(chatId, texts.DEADLINE_PASSED_LINES);
    return;
  }

  const file = extractFile(message);
  if (!file) return;

  const existing = await getSubmissionFor(assignment.id, dbUser.id);
  if (existing && isOccupied(existing.status)) {
    await sendText(chatId, texts.assignmentOccupiedLines(labelFor(existing.status, localeOf(dbUser))));
    return;
  }

  let submission;
  try {
    if (existing) {
      submission = await replaceSubmissionContent(
        existing,
        message.message_id ?? null,
        file.fileId,
        file.fileType,
        file.fileSize,
        now,
        file.caption,
      );
    } else {
      submission = await createSubmission({
        assignmentId: assignment.id,
        userId: dbUser.id,
        messageId: message.message_id ?? null,
        fileId: file.fileId,
        fileType: file.fileType,
        fileSize: file.fileSize,
        transcript: file.caption,
        submittedAt: now,
        status: PENDING,
      });
    }
  } catch (error) {
    const current = await getSubmissionFor(assignment.id, dbUser.id);
    if (current && isOccupied(current.status)) {
      await sendText(chatId, texts.assignmentOccupiedLines(labelFor(current.status, localeOf(dbUser))));
      return;
    }
    console.error("could not store submission", assignment.id, error);
    await sendText(chatId, texts.DUPLICATE_SUBMISSION_LINES);
    return;
  }

  await sendText(chatId, texts.submissionSentToTeacherLines(assignment.title));
  await processSubmission(chatId, dbUser, submission, assignment);
}

async function processSubmission(chatId, dbUser, submission, assignment) {
  const sourceVersion = Number(submission.content_version ?? 1);
  let fileBytes = null;
  try {
    fileBytes = await api.getFileContent(submission.file_id);
  } catch (error) {
    console.error("failed to download file for submission", submission.id, error);
    fileBytes = null;
  }

  if (!fileBytes) {
    await createReview(submission.id, null, "failed", null, sourceVersion);
    await reportToSupervisors(dbUser, assignment, submission, null);
    await sendText(chatId, texts.FILE_UNAVAILABLE_LINES);
    return;
  }

  const provider = await buildAiProvider();
  // Real file types come from bytes because generic metadata makes Gemini reject files
  const mimeType = detectMimeType(fileBytes, submission.file_type);
  const summary = mimeType
    ? await summarizeSubmission(provider, fileBytes, mimeType)
    : null;

  if (!summary) {
    await createReview(submission.id, null, "failed", null, sourceVersion);
    await reportToSupervisors(dbUser, assignment, submission, null);
    await sendText(chatId, texts.AI_UNAVAILABLE_LINES);
    return;
  }

  await createReview(
    submission.id,
    summary.summary_fa,
    "pending_confirmation",
    summary.topic,
    sourceVersion,
  );
  await reportToSupervisors(dbUser, assignment, submission, summary.summary_fa);

  await sendText(
    chatId,
    texts.submissionReviewedLines(summary.summary_fa),
    keyboards.confirmUnderstoodKeyboard(submission.id),
  );

  await offerVocabSuggestion(
    chatId,
    dbUser,
    assignment,
    submission,
    provider,
    summary,
    fileBytes,
    mimeType,
  );
}

async function reportToSupervisors(dbUser, assignment, submission, aiSummary) {
  const group = await getGroup(assignment.group_id);
  if (!group) {
    console.warn("group missing for assignment", assignment.id);
    return;
  }
  try {
    await sendSubmissionReport(assignment, group, dbUser, submission, aiSummary);
  } catch (error) {
    console.error("submission report failed", submission.id, error);
  }
}

async function offerVocabSuggestion(
  chatId,
  dbUser,
  assignment,
  submission,
  provider,
  summary,
  fileBytes = null,
  mimeType = null,
) {
  try {
    const settings = await loadSettings();
    if (!settings.vocabAutoExtract || !settings.gemini_api_key) return;

    const words = await extractVocab(
      provider,
      assignment.title,
      summary.summary_fa,
      summary.topic,
      fileBytes,
      mimeType,
    );
    if (!words || words.length === 0) return;

    const loc = localeOf(dbUser);
    await setState(chatId, dbUser.telegram_id, SubmissionState.VOCAB_CONFIRM, {
      vocab_words: words,
      vocab_submission_id: submission.id,
    });

    const lines = [t(loc, "vocab_suggestion_title"), ""];
    for (const entry of words.slice(0, 10)) {
      lines.push(texts.vocabShowItemLines(entry.word, entry.translation_fa));
    }
    lines.push("", t(loc, "vocab_suggestion_question"));
    await sendText(chatId, lines, keyboards.vocabConfirmKeyboard(submission.id, loc));
  } catch (error) {
    console.error("vocab suggestion failed", submission.id, error);
  }
}

async function cmdSetup(chatId, message, dbUser) {
  const group = await getOrCreateGroup(chatId, message.chat.title ?? null);
  if (!group.is_active) {
    // Only members removed by deactivation return with the group
    const restored = await reactivateGroup(group.id);
    await ensureMemberRole(group.id, dbUser.id, "admin");
    await logAudit({
      action: AUDIT_ACTIONS.GROUP_REACTIVATED,
      chatId,
      groupId: group.id,
      actorTelegramId: message.from?.id ?? null,
      actorUsername: message.from?.username ?? null,
      source: "command",
      meta: { restored: restored.restored ?? 0 },
    });
    await sendText(chatId, texts.groupReactivatedLines(group.title));
    return;
  }

  // Setup preserves existing owners and assigns ownership to the first group admin
  // Global bot admins always remain group owners
  const owner = await ensureGroupOwner(group.id);
  const isGlobalAdmin = await isGlobalAdminUser(dbUser.id);
  await ensureMemberRole(group.id, dbUser.id, owner ? "admin" : "owner");
  if (isGlobalAdmin) {
    await changeRole(group.id, dbUser.id, OWNER, dbUser.id);
  }
  await sendText(chatId, texts.groupRegisteredLines(group.title));
  // Role changes refresh the teacher command menu
  await ensureBotSetup();
}

// Members can be resolved from replies usernames numeric ids or recent speakers
async function cmdAddMember(chatId, message, command) {
  const group = await getGroupByChatId(chatId);
  if (!group) {
    await sendText(chatId, texts.GROUP_NOT_REGISTERED_LINES);
    return;
  }

  const target = await resolveTargetUser(message, command);
  if (target.error) {
    await sendText(chatId, target.error);
    return;
  }

  if (!target.user) {
    await showMemberCandidates(chatId, group, message);
    return;
  }

  await addMemberToGroup(chatId, group, target.user);
}

async function resolveTargetUser(message, command) {
  const reply = repliedMessage(message);
  if (reply) {
    const author = repliedAuthor(reply);
    if (!author || author.is_bot) return { user: null, error: texts.INVALID_USER_LINES };
    return {
      user: await getOrCreateUser(author.id, author.username ?? null, author.first_name ?? null),
    };
  }

  const token = firstToken(command?.args ?? "");
  if (!token) return { user: null, error: null };

  if (/^-?\d+$/.test(token)) {
    return { user: await getOrCreateUser(Number(token), null), error: null };
  }

  const username = token.replace(/^@/, "");
  const known = await getUserByUsername(username);
  if (!known) return { user: null, error: texts.ADD_MEMBER_UNKNOWN_TARGET_LINES };
  return { user: known, error: null };
}

async function addMemberToGroup(chatId, group, user) {
  const { member, created } = await addMemberWithStatus(group.id, user.id, "member");
  const fullName = fullNameOf(user);

  if (!created) {
    await sendText(
      chatId,
      texts.memberAlreadyAddedLines(fullName, user.telegram_id, roleLabel(member.role, currentLocale())),
    );
    return { added: false };
  }
  await sendText(chatId, texts.memberAddedLines(fullName, user.telegram_id));
  return { added: true };
}

// Recent speakers can be added with one tap
async function showMemberCandidates(chatId, group, message) {
  const threadId = message?.message_thread_id ?? null;
  const posters = await recentGroupPosters(chatId, threadId, 20);
  const members = await getGroupMembers(group.id);
  const memberUserIds = new Set(members.map((member) => member.user_id));
  const candidates = [];

  for (const poster of posters) {
    const user = await getUserByTelegramId(poster.user_id);
    if (user && memberUserIds.has(user.id)) continue;
    if (candidates.some((item) => item.userId === poster.user_id)) continue;
    candidates.push({
      userId: poster.user_id,
      label: poster.username
        ? `@${esc(poster.username)} — ${esc(poster.user_id)}`
        : `${texts.NO_USERNAME} — ${esc(poster.user_id)}`,
    });
    if (candidates.length >= 8) break;
  }

  if (candidates.length === 0) {
    await sendText(chatId, texts.ADD_MEMBER_NO_CANDIDATES_LINES);
    return;
  }

  await sendText(
    chatId,
    texts.ADD_MEMBER_CANDIDATES_HEADER,
    keyboards.candidateMembersKeyboard(candidates.map((item) => [item.userId, item.label])),
  );
}

// Role changes resolve members from replies or command arguments
async function cmdSetRole(chatId, message, dbUser, command) {
  const words = String(command.args ?? "").trim().split(/\s+/).filter(Boolean);
  const role = parseRole(words[0] ?? "");
  if (!role) {
    await sendText(chatId, texts.SET_ROLE_INVALID_LINES);
    return;
  }

  const group = await getGroupByChatId(chatId);
  if (!group) {
    await sendText(chatId, texts.GROUP_NOT_REGISTERED_LINES);
    return;
  }

  const reply = repliedMessage(message);
  const token = words[1] ?? "";
  let target = null;

  if (reply) {
    const author = repliedAuthor(reply);
    if (!author || author.is_bot) {
      await sendText(chatId, texts.INVALID_USER_LINES);
      return;
    }
    target = await getOrCreateUser(author.id, author.username ?? null, author.first_name ?? null);
  } else if (token) {
    target = await resolveUserByToken(token);
    if (!target) {
      await sendText(chatId, texts.SET_ROLE_UNKNOWN_TARGET_LINES);
      return;
    }
  } else {
    await showMembersForRole(chatId, group);
    return;
  }

  await applyRole(chatId, group, target, role, dbUser.id);
}

async function resolveUserByToken(token) {
  if (/^-?\d+$/.test(token)) {
    return await getUserByTelegramId(Number(token));
  }
  return await getUserByUsername(token.replace(/^@/, ""));
}

async function showMembersForRole(chatId, group) {
  const rows = await getGroupMembersWithUsers(group.id);
  if (rows.length === 0) {
    await sendText(chatId, texts.SET_ROLE_NO_MEMBERS_LINES);
    return;
  }

  const items = rows.map(({ member, user }) => [
    user.telegram_id,
    `${user.first_name ? esc(user.first_name) : user.username ? `@${esc(user.username)}` : texts.NO_USERNAME}${
      member.role === "owner" ? texts.ROLE_OWNER_SUFFIX : member.role === "admin" ? texts.ROLE_ADMIN_SUFFIX : ""
    }`,
  ]);

  await sendText(chatId, texts.SET_ROLE_PICK_HEADER, keyboards.groupMembersKeyboard(items));
}

async function applyRole(chatId, group, target, role, actorUserId) {
  const result = await changeRole(group.id, target.id, role, actorUserId);
  const fullName = fullNameOf(target);

  if (!result.ok) {
    await sendText(chatId, texts.roleFailureLines(result.reason, fullName));
    return result;
  }
  if (result.reason === "unchanged") {
    await sendText(chatId, texts.roleUnchangedLines(fullName, roleLabel(role, currentLocale())));
    return result;
  }
  await sendText(
    chatId,
    texts.roleChangedLines(
      fullName,
      roleLabel(result.previous, currentLocale()),
      roleLabel(result.role, currentLocale()),
      target.telegram_id,
    ),
  );
  return result;
}

// Private teacher management works without current group membership
async function cmdAdmins(chatId, dbUser, isAdmin) {
  const groups = await teacherGroups(dbUser.id, isAdmin);
  if (groups.length === 0) {
    await sendText(chatId, texts.ADMINS_NO_GROUPS_LINES);
    return;
  }

  const items = groups.map((group) => [
    group.id,
    group.title || texts.groupFallbackTitle(group.id),
  ]);
  await sendText(chatId, texts.adminsMenuLines(groups.length), keyboards.teacherGroupsKeyboard(items));
}

// The private sweep finds deleted groups that cannot receive group commands
async function cmdSyncGroups(chatId, dbUser, isAdmin) {
  const result = await sweepTeacherGroups(dbUser.id, { isSuperadmin: isAdmin });
  const dead = result.deadGroups ?? [];
  if (result.checked === 0 && dead.length === 0) {
    await sendText(chatId, texts.ADMINS_NO_GROUPS_LINES);
    return;
  }

  const keyboard =
    dead.length > 0
      ? keyboards.deadGroupsKeyboard(
          dead.map((group) => [
            group.id,
            `${group.title || texts.groupFallbackTitle(group.id)} (${group.chat_id})`,
          ]),
        )
      : undefined;
  await sendText(chatId, texts.syncSweepLines(result), keyboard);
}

async function cmdMembers(chatId) {  const group = await getGroupByChatId(chatId);
  if (!group) {
    await sendText(chatId, texts.MEMBERS_GROUP_NOT_REGISTERED_LINES);
    return;
  }

  const rows = await getGroupMembersWithUsers(group.id);
  if (rows.length === 0) {
    await sendText(chatId, texts.MEMBERS_EMPTY_LINES);
    return;
  }

  const lines = [texts.MEMBERS_HEADER.replace("{count}", String(rows.length)), ""];
  let index = 0;
  for (const { member, user } of rows) {
    index += 1;
    const roleMark =
      member.role === "owner"
        ? texts.ROLE_OWNER_SUFFIX
        : member.role === "admin"
          ? texts.ROLE_ADMIN_SUFFIX
          : "";
    const username = user.first_name ? esc(user.first_name) : user.username ? `@${esc(user.username)}` : texts.NO_USERNAME;
    lines.push(`${index}. ${username}${roleMark}`);
  }
  await sendText(chatId, lines);
}

// Member removal never creates a user for an unknown target
async function cmdRemoveMember(chatId, message, command) {
  const group = await getGroupByChatId(chatId);
  if (!group) {
    await sendText(chatId, texts.GROUP_NOT_REGISTERED_LINES);
    return;
  }

  const target = await resolveMemberTarget(message, command);
  if (target.error) {
    await sendText(chatId, target.error);
    return;
  }
  if (!target.user) {
    await sendText(chatId, texts.REMOVE_MEMBER_USAGE_LINES);
    return;
  }

  const result = await revokeMemberAccess(group, target.user, {
    actorTelegramId: message.from?.id ?? null,
    actorUsername: message.from?.username ?? null,
  });
  if (!result.removed) {
    await sendText(chatId, texts.REMOVE_MEMBER_NOT_IN_GROUP_LINES);
    return;
  }

  await sendText(chatId, texts.removeMemberDoneLines(fullNameOf(target.user), target.user.telegram_id));
}

// Forget preserves history while revoking access and canceling reminders
async function cmdForgetGroup(chatId, message) {
  const group = await getGroupByChatId(chatId);
  if (!group) {
    await sendText(chatId, texts.GROUP_NOT_REGISTERED_LINES);
    return;
  }

  const result = await forgetGroup(group, {
    actorTelegramId: message.from?.id ?? null,
    actorUsername: message.from?.username ?? null,
  });
  if (!result.ok) {
    await sendText(chatId, texts.GROUP_INACTIVE_LINES);
    return;
  }
  await sendText(chatId, texts.forgetGroupDoneLines(group.title ?? group.chat_id));
}

// Group deletion permanently removes all associated records
async function cmdDeleteGroup(chatId, message, command) {
  const group = await getGroupByChatId(chatId);
  if (!group) {
    await sendText(chatId, texts.GROUP_NOT_REGISTERED_LINES);
    return;
  }

  if (firstToken(command?.args ?? "") !== "yes") {
    await sendText(chatId, texts.DELETE_GROUP_USAGE_LINES);
    return;
  }

  await purgeGroup(group, {
    actorTelegramId: message.from?.id ?? null,
    actorUsername: message.from?.username ?? null,
  });
  await sendText(chatId, texts.deleteGroupDoneLines(group.title ?? group.chat_id));
}

async function resolveMemberTarget(message, command) {
  const reply = repliedMessage(message);
  if (reply) {
    const author = repliedAuthor(reply);
    if (!author || author.is_bot) return { user: null, error: texts.INVALID_USER_LINES };
    return { user: await getUserByTelegramId(author.id), error: null };
  }

  const token = firstToken(command?.args ?? "");
  if (!token) return { user: null, error: null };
  const user = await resolveUserByToken(token);
  if (!user) return { user: null, error: texts.REMOVE_MEMBER_UNKNOWN_TARGET_LINES };
  return { user, error: null };
}

// Manual sync removes stale access when membership events are unavailable
async function cmdSync(chatId) {
  const result = await syncGroup(chatId);
  if (!result.ok) {
    const lines = result.reason === "group_inactive" ? texts.GROUP_INACTIVE_LINES : texts.GROUP_NOT_REGISTERED_LINES;
    await sendText(chatId, lines);
    return;
  }
  if (result.reason === "group_gone") {
    await sendText(chatId, texts.syncGroupGoneLines());
    return;
  }
  await sendText(chatId, texts.syncDoneLines(result));
}

function extractFile(message) {
  const caption = String(message?.caption ?? "").trim() || null;
  const photos = Array.isArray(message.photo) ? message.photo : null;
  if (photos && photos.length > 0) {
    const best = photos[photos.length - 1];
    return {
      fileId: best.file_id,
      fileType: "photo",
      fileSize: best.file_size ?? null,
      caption,
    };
  }
  const document = message.document;
  if (document) {
    return {
      fileId: document.file_id,
      fileType: "document",
      fileSize: document.file_size ?? null,
      caption,
    };
  }
  return null;
}

function fullNameOf(user) {
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
  if (name) return name;
  if (user.username) return `@${user.username}`;
  return String(user.telegram_id ?? user.id ?? "");
}

function firstToken(args) {
  return String(args ?? "").trim().split(/\s+/).filter(Boolean)[0] ?? "";
}

async function emptyAssignmentsLines(dbUser) {
  const memberships = await getUserGroups(dbUser.id);
  if (memberships.length > 0) return texts.NO_TODAY_ASSIGNMENTS_LINES;
  return [
    ...texts.NO_GROUP_MEMBERSHIP_LINES,
    "",
    texts.MEMBER_AFTER_ADD_NOTE,
  ];
}

function windowOf(assignment) {
  return new DateRange(assignment.starts_on, assignment.ends_on);
}

function sortAssignments(assignments, statuses) {
  return [...assignments].sort((left, right) => {
    const leftKey = sortKey(statuses[left.id] ?? null);
    const rightKey = sortKey(statuses[right.id] ?? null);
    if (leftKey !== rightKey) return leftKey - rightKey;
    return String(left.due_at).localeCompare(String(right.due_at));
  });
}
