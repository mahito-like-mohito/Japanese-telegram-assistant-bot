// Telegram membership events require bot admin access and stale records need periodic synchronization
// Each run checks a bounded batch and stores its turn cursor in settings

import { api } from "sdk";

import { AUDIT_ACTIONS, logAudit } from "../repo/audit.js";
import {
  deactivateGroup,
  getGroupByChatId,
  listAdminGroupsForUser,
  listGoneGroups,
} from "../repo/groups.js";
import { LEFT_REASONS } from "../repo/member_history.js";
import { removeMember } from "../repo/members.js";
import { selectAll, sql } from "../db.js";
import { getUserById } from "../users.js";
import { isoUtc } from "../time.js";
import { readSyncCursor, writeSyncCursor } from "../config.js";

export const DEFAULT_BATCH = 20;

export const DEADLINE_MS = 6000;

export const GROUP_REASON_GONE = "group_gone";

export const DEFAULT_SWEEP_GROUPS = 20;

export const SWEEP_MEMBER_BATCH = 5;

export async function syncGroup(
  chatId,
  { batch = DEFAULT_BATCH, deadlineMs = DEADLINE_MS } = {},
) {
  const group = await getGroupByChatId(chatId);
  if (!group) return result("group_unknown");
  if (!group.is_active) return result("group_inactive");

  const status = await groupStatus(chatId);
  if (status.state === "gone") {
    return await deactivateGoneGroup(group, chatId);
  }

  return await syncMembers(group, status.botIsAdmin, { batch, deadlineMs });
}

// The private sweep checks deleted groups first and checks members only while time remains
export async function sweepTeacherGroups(
  userId,
  { isSuperadmin = false, maxGroups = DEFAULT_SWEEP_GROUPS, deadlineMs = DEADLINE_MS } = {},
) {
  const groups = await listAdminGroupsForUser(userId, isSuperadmin);
  const startedAt = Date.now();
  const alive = [];
  const gone = [];
  let checked = 0;

  for (const group of groups) {
    if (checked >= maxGroups) break;
    if (Date.now() - startedAt > deadlineMs * 0.5) break;
    checked += 1;

    const status = await groupStatus(group.chat_id);
    if (status.state === "gone") {
      await deactivateGoneGroup(group, group.chat_id);
      gone.push(group);
    } else {
      alive.push({ group, botIsAdmin: status.botIsAdmin });
    }
  }

  let removed = 0;
  let membersChecked = 0;
  for (const item of alive) {
    const left = deadlineMs - (Date.now() - startedAt);
    if (left <= 500) break;
    const outcome = await syncMembers(item.group, item.botIsAdmin, {
      batch: SWEEP_MEMBER_BATCH,
      deadlineMs: left,
    });
    if (outcome.reason === GROUP_REASON_GONE) {
      gone.push(item.group);
      continue;
    }
    removed += outcome.removed;
    membersChecked += outcome.checked;
  }

  const known = await listGoneGroups(userId, isSuperadmin);
  const deadGroups = [];
  const seen = new Set();
  for (const group of [...gone, ...known]) {
    if (seen.has(group.id)) continue;
    seen.add(group.id);
    deadGroups.push({
      id: group.id,
      chat_id: group.chat_id,
      title: group.title ?? null,
    });
  }

  return {
    ok: true,
    reason: "swept",
    checked,
    alive: alive.length,
    gone: deadGroups.length,
    deadGroups,
    removed,
    membersChecked,
    remaining: Math.max(0, groups.length - checked),
  };
}

async function groupStatus(chatId) {
  if (!(await groupExists(chatId))) return { state: "gone", botIsAdmin: false };

  // Telegram membership errors revoke access only when the bot is a group admin
  const botStatus = await botMemberStatus(chatId);
  if (botStatus === "group_gone") return { state: "gone", botIsAdmin: false };
  return {
    state: "alive",
    botIsAdmin: botStatus === "administrator" || botStatus === "creator",
  };
}

async function syncMembers(group, botIsAdmin, { batch, deadlineMs }) {
  const chatId = group.chat_id;
  const cursor = await readSyncCursor(group.id);
  let pending = await membersAfter(group.id, cursor);
  let restarted = false;
  if (pending.length === 0) {
    pending = await membersAfter(group.id, 0);
    restarted = true;
  }

  const startedAt = Date.now();
  let checked = 0;
  let removed = 0;

  for (const member of pending) {
    if (checked >= batch) break;
    if (Date.now() - startedAt > deadlineMs) break;

    const user = await getUserById(member.user_id);
    if (!user) continue;

    const status = await memberStatus(chatId, user.telegram_id, botIsAdmin);
    checked += 1;

    if (status === "group_gone") {
      return await deactivateGoneGroup(group, chatId);
    }

    if (status === "left" || status === "kicked") {
      const at = isoUtc();
      await removeMember(group.id, member.user_id, {
        reason: status === "kicked" ? LEFT_REASONS.KICKED : LEFT_REASONS.LEFT,
        at,
      });
      await logAudit({
        action:
          status === "kicked" ? AUDIT_ACTIONS.MEMBER_KICKED : AUDIT_ACTIONS.MEMBER_LEFT,
        chatId,
        groupId: group.id,
        targetTelegramId: user.telegram_id,
        targetUsername: user.username ?? null,
        source: "sync",
        meta: { status },
        at,
      });
      removed += 1;
      continue;
    }

    if (status === "unknown") continue;
    await writeSyncCursor(group.id, member.id);
  }

  return {
    ok: true,
    reason: "synced",
    checked,
    removed,
    remaining: Math.max(0, pending.length - checked),
    restarted,
    botIsAdmin,
  };
}

async function deactivateGoneGroup(group, chatId) {
  const at = isoUtc();
  const deactivated = await deactivateGroup(group.id, { reason: GROUP_REASON_GONE, at });
  await logAudit({
    action: AUDIT_ACTIONS.GROUP_DEACTIVATED,
    chatId,
    groupId: group.id,
    source: "sync",
    meta: { reason: GROUP_REASON_GONE },
    at,
  });
  return {
    ok: true,
    reason: GROUP_REASON_GONE,
    checked: 0,
    removed: deactivated.removed ?? 0,
    remaining: 0,
  };
}

async function groupExists(chatId) {
  try {
    await api.getChat({ chat_id: chatId });
    return true;
  } catch (error) {
    const description = String(error?.description ?? error?.message ?? "").toLowerCase();
    if (Number(error?.code ?? 0) === 400 && description.includes("chat not found")) return false;
    return true;
  }
}

async function memberStatus(chatId, telegramId, botIsAdmin) {
  try {
    const member = await api.getChatMember({ chat_id: chatId, user_id: telegramId });
    const status = String(member?.status ?? "");
    if (status === "left" || status === "kicked") return status;
    return "member";
  } catch (error) {
    const code = Number(error?.code ?? 0);
    const description = String(error?.description ?? error?.message ?? "").toLowerCase();
    if (code === 400) {
      if (description.includes("chat")) return "group_gone";
      // A missing user means departure only when the bot is a group admin
      if (botIsAdmin) return "left";
      return "unknown";
    }
    if (code === 403 && description.includes("kick")) return "group_gone";
    return "unknown";
  }
}

async function botMemberStatus(chatId) {
  const identity = await botIdentity();
  if (!identity?.id) return "unknown";
  try {
    const member = await api.getChatMember({ chat_id: chatId, user_id: identity.id });
    return String(member?.status ?? "unknown");
  } catch (error) {
    const code = Number(error?.code ?? 0);
    const description = String(error?.description ?? error?.message ?? "").toLowerCase();
    if (code === 400 && description.includes("chat")) return "group_gone";
    return "unknown";
  }
}

let identityCache = null;

async function botIdentity() {
  if (identityCache) return identityCache;
  try {
    const me = await api.getMe();
    identityCache = { id: me?.id ?? null, username: me?.username ?? null };
  } catch (error) {
    identityCache = { id: null, username: null };
  }
  return identityCache;
}

export function resetBotIdentity() {
  identityCache = null;
}

async function membersAfter(groupId, memberId) {
  return await selectAll(sql`
    SELECT * FROM group_members
    WHERE group_id = ${groupId} AND id > ${memberId}
    ORDER BY id
  `);
}

function result(reason) {
  return { ok: false, reason, checked: 0, removed: 0, remaining: 0 };
}
