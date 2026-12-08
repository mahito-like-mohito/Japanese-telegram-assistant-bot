// Bot departure cancels reminders and revokes access while return restores deactivated memberships

import { handleBotStatusChange } from "../lib/services/membership.js";

export default async function (update, ctx) {
  try {
    return await handleBotStatusChange(update);
  } catch (error) {
    console.error("my chat member handler failed", error);
    return null;
  }
}
