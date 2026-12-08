// Membership rows grant access while history rows only record past membership

import { getUserById, getUserByTelegramId } from "../users.js";
import { AUDIT_ACTIONS, logAudit } from "../repo/audit.js";
import {
  deactivateGroup,
  deleteGroup,
  getGroupByChatId,
  reactivateGroup,
} from "../repo/groups.js";
import { LEFT_REASONS } from "../repo/member_history.js";
import { getGroupAdminUsers, getMember, removeMember } from "../repo/members.js";
import { isoUtc } from "../time.js";

import { sendText } from "../bot/_helpers.js";
import { textsFor } from "../bot/texts.js";
import { isTeacherRole } from "./roles.js";

export const LEFT_STATUSES = ["left", "kicked"];
export const BOT_ACTIVE_STATUSES = ["member", "administrator", "creator"];

export const GROUP_REASONS = {
  BOT_REMOVED: "bot_removed",
  FORGOTTEN_BY_TEACHER: "forgotten_by_teacher",
};

export async function handleMemberStatusChange(update) {
  const chatId = update?.chat?.id ?? null;
  const status = update?.new_chat_member?.status ?? null;
  const telegramId = update?.new_chat_member?.user?.id ?? null;
  if (!chatId || !telegramId || !status) return { changed: false, reason: "incomplete" };
  if (!LEFT_STATUSES.includes(status)) return { changed: false, reason: "status_ignored" };

  const group = await getGroupByChatId(chatId);
  if (!group) return { changed: false, reason: "group_unknown" };
  if (!group.is_active) return { changed: false, reason: "group_inactive" };

  const user = await getUserByTelegramId(telegramId);
  if (!user) return { changed: false, reason: "user_unknown" };

  const member = await getMember(group.id, user.id);
  if (!member) return { changed: false, reason: "not_member" };

  const reason = status === "kicked" ? LEFT_REASONS.KICKED : LEFT_REASONS.LEFT;
  const at = isoUtc();
  await removeMember(group.id, user.id, { reason, at });

  await logAudit({
    action:
      reason === LEFT_REASONS.KICKED ? AUDIT_ACTIONS.MEMBER_KICKED : AUDIT_ACTIONS.MEMBER_LEFT,
    chatId,
    groupId: group.id,
    targetTelegramId: telegramId,
    targetUsername: user.username ?? null,
    actorTelegramId: update?.from?.id ?? null,
    actorUsername: update?.from?.username ?? null,
    source: "event",
    meta: { role: member.role },
    at,
  });

  if (isTeacherRole(member.role)) {
    const admins = await getGroupAdminUsers(group.id);
    await notifyUsers(admins, (recipient) =>
      textsFor(recipient.locale ?? "fa").teacherLeftLines(user.username ?? String(telegramId)),
    );
  }

  return { changed: true, reason, group, member, user, at };
}

export async function handleBotStatusChange(update) {
  const chatId = update?.chat?.id ?? null;
  const status = update?.new_chat_member?.status ?? null;
  if (!chatId || !status) return { changed: false, reason: "incomplete" };

  const group = await getGroupByChatId(chatId);
  if (!group) return { changed: false, reason: "group_unknown" };

  if (LEFT_STATUSES.includes(status)) {
    if (!group.is_active) return { changed: false, reason: "already_inactive" };
    const at = isoUtc();
    const result = await deactivateGroup(group.id, { reason: GROUP_REASONS.BOT_REMOVED, at });
    await logAudit({
      action: AUDIT_ACTIONS.GROUP_DEACTIVATED,
      chatId,
      groupId: group.id,
      actorTelegramId: update?.from?.id ?? null,
      actorUsername: update?.from?.username ?? null,
      source: "event",
      meta: { reason: GROUP_REASONS.BOT_REMOVED, status },
      at,
    });
    const admins = await usersOf(result.members.filter((row) => isTeacherRole(row.role)));
    await notifyUsers(admins, (recipient) =>
      textsFor(recipient.locale ?? "fa").groupBotRemovedLines(group.title ?? group.chat_id),
    );
    return { changed: true, reason: GROUP_REASONS.BOT_REMOVED, group: result.group, removed: result.removed };
  }

  if (BOT_ACTIVE_STATUSES.includes(status)) {
    if (group.is_active) return { changed: false, reason: "already_active" };
    const at = isoUtc();
    const result = await reactivateGroup(group.id, at);
    await logAudit({
      action: AUDIT_ACTIONS.GROUP_REACTIVATED,
      chatId,
      groupId: group.id,
      actorTelegramId: update?.from?.id ?? null,
      actorUsername: update?.from?.username ?? null,
      source: "event",
      meta: { reason: "bot_added", status },
      at,
    });
    return { changed: true, reason: "bot_added", group: result.group, restored: result.restored };
  }

  return { changed: false, reason: "status_ignored" };
}

export async function revokeMemberAccess(
  group,
  target,
  { actorTelegramId = null, actorUsername = null, source = "command" } = {},
) {
  const member = await getMember(group.id, target.id);
  if (!member) return { removed: false, reason: "not_member" };

  const at = isoUtc();
  await removeMember(group.id, target.id, { reason: LEFT_REASONS.REMOVED_BY_TEACHER, at });
  await logAudit({
    action: AUDIT_ACTIONS.MEMBER_REMOVED,
    chatId: group.chat_id,
    groupId: group.id,
    targetTelegramId: target.telegram_id,
    targetUsername: target.username ?? null,
    actorTelegramId,
    actorUsername,
    source,
    meta: { role: member.role },
    at,
  });

  if (isTeacherRole(member.role)) {
    const admins = await getGroupAdminUsers(group.id);
    await notifyUsers(admins, (recipient) =>
      textsFor(recipient.locale ?? "fa").teacherRemovedLines(target.username ?? String(target.telegram_id)),
    );
  }

  return { removed: true, member, at };
}

export async function forgetGroup(
  group,
  { actorTelegramId = null, actorUsername = null, source = "command" } = {},
) {
  const result = await deactivateGroup(group.id, {
    reason: GROUP_REASONS.FORGOTTEN_BY_TEACHER,
  });
  if (!result.ok) return result;

  await logAudit({
    action: AUDIT_ACTIONS.GROUP_DEACTIVATED,
    chatId: group.chat_id,
    groupId: group.id,
    actorTelegramId,
    actorUsername,
    source,
    meta: { reason: GROUP_REASONS.FORGOTTEN_BY_TEACHER },
  });

  const admins = await usersOf(result.members.filter((row) => isTeacherRole(row.role)));
  await notifyUsers(admins, (recipient) =>
    textsFor(recipient.locale ?? "fa").groupForgottenLines(group.title ?? group.chat_id),
  );
  return result;
}

export async function purgeGroup(
  group,
  { actorTelegramId = null, actorUsername = null, source = "command" } = {},
) {
  const admins = await getGroupAdminUsers(group.id);
  await deleteGroup(group.id);
  await logAudit({
    action: AUDIT_ACTIONS.GROUP_DELETED,
    chatId: group.chat_id,
    groupId: null,
    actorTelegramId,
    actorUsername,
    source,
    meta: { title: group.title ?? null, chat_id: group.chat_id },
  });
  await notifyUsers(admins, (recipient) =>
    textsFor(recipient.locale ?? "fa").groupDeletedLines(group.title ?? group.chat_id),
  );
  return { ok: true };
}

async function usersOf(memberRows) {
  const users = [];
  for (const row of memberRows ?? []) {
    const user = await getUserById(row.user_id);
    if (user) users.push(user);
  }
  return users;
}

async function notifyUsers(users, buildLines) {
  for (const user of users ?? []) {
    const lines = buildLines(user);
    if (!lines) continue;
    try {
      await sendText(user.telegram_id, lines);
    } catch (error) {
      console.error("could not notify the user", user.telegram_id, error);
    }
  }
}
