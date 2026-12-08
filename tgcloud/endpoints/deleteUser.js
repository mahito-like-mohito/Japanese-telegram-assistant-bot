
import { badRequest, currentUser, forbidden, superadminOf } from "../lib/api.js";
import { deleteUser, getUserByTelegramId } from "../lib/users.js";

export default async function deleteUserEndpoint(input, ctx) {
  const admin = await currentUser(ctx);
  if (!(await superadminOf(admin))) {
    forbidden("admin_only", "only a bot admin can delete a user");
  }

  const telegramId = Number(input?.telegram_id);
  if (!Number.isInteger(telegramId)) {
    badRequest("invalid_field", "telegram_id must be an integer");
  }
  if (telegramId === Number(admin.telegram_id)) {
    badRequest("invalid_field", "an admin cannot delete their own account here");
  }

  const user = await getUserByTelegramId(telegramId);
  if (!user) return { deleted: false, reason: "unknown_user", telegram_id: telegramId };

  const deleted = await deleteUser(user.id);
  return {
    deleted,
    telegram_id: telegramId,
    username: user.username ?? null,
  };
}
