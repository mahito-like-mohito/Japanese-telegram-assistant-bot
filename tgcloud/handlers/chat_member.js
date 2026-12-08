// Telegram sends member departure events only when the bot is a group admin

import { handleMemberStatusChange } from "../lib/services/membership.js";

export default async function (update, ctx) {
  try {
    return await handleMemberStatusChange(update);
  } catch (error) {
    console.error("chat member handler failed", error);
    return null;
  }
}
