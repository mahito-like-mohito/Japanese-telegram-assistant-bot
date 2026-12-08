
import { badRequest, currentUser, fieldStr, roleFlags } from "../lib/api.js";
import { userDict } from "../lib/presenters.js";
import { LOCALES, THEMES, setPreferences } from "../lib/users.js";

export default async function preferences(input, ctx) {
  const user = await currentUser(ctx);

  const locale = fieldStr(input, "locale", false);
  const theme = fieldStr(input, "theme", false);

  if (locale === null && theme === null) {
    badRequest("nothing_to_update", "send at least one of locale or theme");
  }
  if (locale !== null && !LOCALES.includes(locale)) {
    badRequest("invalid_locale", `locale must be one of ${LOCALES}`);
  }
  if (theme !== null && !THEMES.includes(theme)) {
    badRequest("invalid_theme", `theme must be one of ${THEMES}`);
  }

  const updated = await setPreferences(user.id, { locale, theme });
  const target = updated || user;
  const roles = await roleFlags(user);
  return { user: userDict(target, roles.superadmin, roles.teacher) };
}
