// Message HTML is intentional and every line receives direction handling

import { esc } from "../text.js";


export const START_GROUP_LINES = [
  "برای ثبت گروه و فعال‌کردن دسترسی اعضا، این دستور را در گروه بفرستید:",
  "<code>/setup</code>",
];

export const SOMETHING_WENT_WRONG = "عملیات انجام نشد. کمی بعد دوباره تلاش کنید.";

export function startLines(isTeacher) {
  if (isTeacher) {
    return [
      "برای ساخت و بررسی تکلیف، از دکمهٔ «Open» در پایین چت، Mini App را باز کنید.",
      "برای دیدن کارکرد دستورها:",
      "<code>/help</code>",
    ];
  }
  return [
    "برای دیدن تکالیف و تحویل فایل، از دکمهٔ «Open» در پایین چت، Mini App را باز کنید.",
    "برای دیدن کارکرد دستورها:",
    "<code>/help</code>",
  ];
}

export const START_AGAIN_LINES = [
  "Mini App از دکمهٔ «Open» در پایین چت باز می‌شود.",
  "برای دیدن کارکرد دستورها:",
  "<code>/help</code>",
];

export const ASSIGNMENT_START_UNAVAILABLE_LINES = [
  "این تکلیف برای شما در دسترس نیست، منقضی شده یا پنهان شده است.",
];

export const ASSIGNMENT_START_FAILED_LINES = [
  "ارسال فایل تکلیف انجام نشد. کمی بعد دوباره تلاش کنید.",
];

export function helpPrivateLines(isTeacher) {
  const lines = ["<b>کارکرد دستورها</b>", ""];
  if (isTeacher) {
    lines.push(
      "<code>/new_assign</code> — ساخت و انتشار تکلیف",
      "<code>/review</code> — بررسی و تأیید یا برگشت تکالیف",
      "<code>/admins</code> — مدیریت معلم‌های گروه",
      "<code>/sync</code> — بررسی گروه‌ها و اعضای آن‌ها",
      "<code>/del</code> — حذف تکالیف برای همهٔ اعضا",
      "<code>/status</code> — نمایش وضعیت گروه‌ها",
    );
  } else {
    lines.push(
      "<code>/today</code> — نمایش تکالیف فعال و وضعیت تحویل",
      "<code>/mytasks</code> — نمایش وضعیت تکالیف من",
    );
  }
  lines.push(
    "<code>/send_assignment</code> — انتخاب تکلیف و ارسال فایل",
    "<code>/vocab</code> — نمایش فهرست واژگان",
    "<code>/vocab_review</code> — مرور فاصله‌دار واژگان",
    "<code>/vocab_add</code> — افزودن واژهٔ دستی",
    "<code>/vocab_del</code> — حذف واژه",
    "<code>/lang</code> — تغییر زبان رابط",
    "<code>/whoami</code> — نمایش شناسه‌های کاربر و چت",
    "<code>/cancel</code> — لغو عملیات نیمه‌کاره",
    "<code>/help</code> — نمایش کارکرد دستورها",
  );
  if (!isTeacher) {
    lines.push(
      "",
      "<b>مراحل تحویل تکلیف</b>",
      "۱. با <code>/send_assignment</code> تکلیف را انتخاب کنید.",
      "۲. عکس یا فایل تمرین را بفرستید.",
      "۳. خلاصهٔ هوش مصنوعی را بخوانید و امتحان را بگیرید یا رد کنید.",
      "۴. به سؤال‌های امتحان پاسخ دهید.",
      "۵. نتیجه پس از تأیید معلم در <code>/today</code> نمایش داده می‌شود.",
    );
  }
  lines.push("", "دکمهٔ «Open» در پایین چت، Mini App را باز می‌کند.");
  return lines;
}

export const HELP_GROUP_LINES = [
  "<b>کارکرد دستورهای گروه</b>",
  "",
  "<code>/setup</code> — ثبت و فعال‌کردن گروه",
  "<code>/add_member</code> — افزودن عضو با username، user id یا پاسخ به پیام عضو",
  "<code>/remove_member</code> — لغو دسترسی یک عضو",
  "<code>/set_role</code> — تغییر نقش عضو به معلم، شاگرد یا مدیر اصلی",
  "<code>/members</code> — نمایش اعضای ثبت‌شده",
  "<code>/sync</code> — بررسی اعضای گروه با تلگرام",
  "<code>/forget_group</code> — غیرفعال‌کردن گروه و لغو یادآورها",
  "<code>/delete_group</code> — پاک‌کردن کامل گروه و سوابقش",
  "<code>/help</code> — نمایش کارکرد دستورها",
  "",
  "برای ساخت تکلیف در چت خصوصی بات:",
  "<code>/new_assign</code>",
];

export function whoamiLines(userId, chatId, chatType, dbUserId, isAdmin) {
  const lines = [
    "<b>شناسه‌های شما</b>",
    "",
    `user_id: <code>${userId === null || userId === undefined ? "—" : esc(userId)}</code>`,
  ];
  if (String(userId) !== String(chatId)) {
    lines.push(`chat_id: <code>${esc(chatId)}</code>`);
  }
  lines.push(
    `chat_type: ${esc(chatType)}`,
    `db_user_id: ${esc(dbUserId)}`,
    `مدیر کل بات: ${isAdmin ? "بله" : "خیر"}`,
  );
  return lines;
}

export const CANCEL_NOTHING_LINES = ["عملیات فعالی برای لغو وجود ندارد."];
export const CANCELLED_LINES = ["عملیات فعال لغو شد."];

export const NO_TODAY_ASSIGNMENTS_LINES = [
  "در حال حاضر تکلیف فعالی برای تحویل ندارید.",
];

export const NO_GROUP_MEMBERSHIP_LINES = [
  "برای دیدن تکالیف باید عضو یک گروه باشید.",
  "از معلم بخواهید این دستور را در گروه بفرستد تا شما را اضافه کند:",
  "<code>/add_member</code>",
];

export const TODAY_HEADER = "<b>تکالیف فعال و وضعیت تحویل</b>";
export const TODAY_FOOTER = "برای انتخاب تکلیف و ارسال فایل:\n<code>/send_assignment</code>";
export const MYTASKS_HEADER = "<b>وضعیت تکالیف من</b>";
export const GROUP_STATUS_HEADER = "<b>وضعیت گروه‌ها</b>";
export const GROUP_NO_ACTIVE_ASSIGNMENT = "تکلیف فعال: ندارد";


export function groupRegisteredLines(title) {
  return [
    `گروه «${esc(title || "بی‌نام")}» ثبت شد.`,
    "برای افزودن عضو جدید، این دستور را در گروه بفرستید:",
    "<code>/add_member</code>",
    "برای ساخت تکلیف در چت خصوصی بات:",
    "<code>/new_assign</code>",
  ];
}

export const ADD_MEMBER_USAGE_LINES = [
  "برای افزودن عضو، یکی از این روش‌ها را انتخاب کنید:",
  "<code>/add_member @username</code>",
  "<code>/add_member user id</code>",
  "یا به پیام عضو پاسخ دهید و سپس این دستور را بفرستید:",
  "<code>/add_member</code>",
];

export const ADD_MEMBER_CANDIDATES_HEADER = [
  "این افراد اخیراً در گروه پیام داده‌اند.",
  "فرد موردنظر را انتخاب کنید:",
];

export const ADD_MEMBER_NO_CANDIDATES_LINES = [
  "فردی اخیراً در این گروه پیام نداده است.",
  "برای افزودن عضو، یکی از این روش‌ها را انتخاب کنید:",
  "<code>/add_member @username</code>",
  "<code>/add_member user id</code>",
  "یا به پیام عضو پاسخ دهید و سپس این دستور را بفرستید:",
  "<code>/add_member</code>",
];

export const ADD_MEMBER_UNKNOWN_TARGET_LINES = [
  "کاربری با این username یا user id پیدا نشد.",
  ...ADD_MEMBER_USAGE_LINES,
];

export const INVALID_USER_LINES = ["این کاربر معتبر نیست."];
export const GROUP_NOT_REGISTERED_LINES =
  "برای ثبت گروه، این دستور را در گروه بفرستید:\n/setup";

export function memberAlreadyAddedLines(fullName, telegramId, roleLabel) {
  return [
    `«${esc(fullName)}» از قبل عضو این گروه است.`,
    `شناسه: <code>${esc(telegramId)}</code>`,
    `نقش: ${esc(roleLabel)}`,
  ];
}

export function memberAddedLines(fullName, telegramId) {
  return [
    `«${esc(fullName)}» اضافه شد.`,
    `شناسه: <code>${esc(telegramId)}</code>`,
    "برای دریافت تکالیف، عضو باید در چت خصوصی این دستور را بفرستد:",
    "<code>/start</code>",
  ];
}

export const SET_ROLE_USAGE_LINES = [
  "برای تغییر نقش عضو، یکی از این دستورها را بفرستید:",
  "<code>/set_role admin</code> — نقش معلم",
  "<code>/set_role student</code> — نقش شاگرد",
  "<code>/set_role owner</code> — دسترسی کامل",
  "برای انتخاب کاربر، username یا user id را بعد از نقش بنویسید.",
  "یا به پیام کاربر پاسخ دهید و فقط نقش را بفرستید.",
  "فقط مدیر اصلی گروه می‌تواند نقش‌ها را تغییر دهد.",
];

export const SET_ROLE_INVALID_LINES = ["نقش واردشده معتبر نیست.", ...SET_ROLE_USAGE_LINES];

export const SET_ROLE_PICK_HEADER = ["نقش عضو موردنظر را انتخاب کنید:"];

export const SET_ROLE_NO_MEMBERS_LINES = [
  "عضوی برای تغییر نقش در این گروه ثبت نشده است.",
  "برای افزودن عضو:",
  "<code>/add_member</code>",
];

export const SET_ROLE_UNKNOWN_TARGET_LINES =
  "عضوی با این username یا user id پیدا نشد.\nبرای دیدن اعضای ثبت‌شده /members را بفرستید.";

export function roleUnchangedLines(fullName, roleLabel) {
  return [`نقش «${esc(fullName)}» همین حالا ${esc(roleLabel)} است.`];
}

export function roleChangedLines(fullName, previousLabel, roleLabel, telegramId) {
  return [
    `نقش «${esc(fullName)}» به <b>${esc(roleLabel)}</b> تغییر کرد.`,
    `نقش قبلی: ${esc(previousLabel)}`,
    `شناسه: <code>${esc(telegramId)}</code>`,
  ];
}

export function roleFailureLines(reason, fullName) {
  const safeName = esc(fullName);
  if (reason === "not_member") {
    return [
      `«${safeName}» عضو این گروه نیست.`,
      "برای افزودن عضو:",
      "<code>/add_member</code>",
    ];
  }
  if (reason === "not_owner") {
    return ["فقط مدیر اصلی گروه می‌تواند نقش‌ها را تغییر دهد."];
  }
  if (reason === "global_admin_protected") {
    return ["نقش مدیر کل قابل تغییر نیست."];
  }
  if (reason === "owner_protected") {
    return ["مدیر اصلی را نمی‌توان تنزل داد.", "ابتدا به فرد دیگری دسترسی کامل بدهید."];
  }
  if (reason === "last_owner") {
    return ["این آخرین مدیر اصلی گروه است.", "ابتدا به فرد دیگری دسترسی کامل بدهید."];
  }
  if (reason === "self_demote") {
    return ["نقش خودتان را نمی‌توانید به شاگرد تغییر دهید."];
  }
  if (reason === "last_admin") {
    return ["این آخرین معلم گروه است.", "ابتدا فرد دیگری را معلم کنید."];
  }
  return ["تغییر نقش انجام نشد."];
}

export const MEMBERS_GROUP_NOT_REGISTERED_LINES = [
  "برای ثبت گروه، این دستور را در گروه بفرستید:",
  "<code>/setup</code>",
];
export const MEMBERS_EMPTY_LINES = [
  "عضوی در این گروه ثبت نشده است.",
  "برای افزودن عضو:",
  "<code>/add_member</code>",
];
export const MEMBERS_HEADER = "<b>اعضای ثبت‌شده ({count} نفر)</b>";

export const REMOVE_MEMBER_USAGE_LINES = [
  "برای گرفتن دسترسی از کاربر، یکی از این روش‌ها را انتخاب کنید:",
  "<code>/remove_member @username</code>",
  "<code>/remove_member user id</code>",
  "یا به پیام کاربر پاسخ دهید و سپس این دستور را بفرستید:",
  "<code>/remove_member</code>",
];

export const REMOVE_MEMBER_UNKNOWN_TARGET_LINES = [
  "عضوی با این username یا user id پیدا نشد.",
  "برای دیدن اعضای ثبت‌شده:",
  "<code>/members</code>",
];

export const REMOVE_MEMBER_NOT_IN_GROUP_LINES = ["این کاربر عضو این گروه نیست."];

export function removeMemberDoneLines(fullName, telegramId) {
  return [
    `دسترسی «${esc(fullName)}» به این گروه گرفته شد.`,
    `شناسه: <code>${esc(telegramId)}</code>`,
  ];
}

export const GROUP_INACTIVE_LINES = [
  "این گروه غیرفعال است و تکالیف آن برای اعضا نمایش داده نمی‌شود.",
  "برای فعال‌کردن دوبارهٔ گروه، این دستور را در گروه بفرستید:",
  "<code>/setup</code>",
];

export function forgetGroupDoneLines(title) {
  return [
    `گروه «${esc(title)}» غیرفعال شد.`,
    "دسترسی اعضا گرفته شد و یادآورهای آن گروه لغو شد.",
    "برای فعال‌کردن دوبارهٔ گروه، این دستور را در گروه بفرستید:",
    "<code>/setup</code>",
  ];
}

export function groupReactivatedLines(title) {
  return [
    `گروه «${esc(title)}» دوباره فعال شد.`,
    "برای افزودن عضو جدید، این دستور را در گروه بفرستید:",
    "<code>/add_member</code>",
  ];
}

export const DELETE_GROUP_USAGE_LINES = [
  "برای پاک‌کردن کامل گروه و تمام سوابق آن، این دستور را بفرستید:",
  "<code>/delete_group yes</code>",
  "این کار تکلیف‌ها، تحویل‌ها و سابقهٔ اعضا را برای همیشه پاک می‌کند و برگشت‌پذیر نیست.",
];

export function deleteGroupDoneLines(title) {
  return [`گروه «${esc(title)}» و تمام سوابق آن برای همیشه پاک شد.`];
}

export function teacherLeftLines(fullName) {
  return [
    `«${esc(fullName)}» که معلم این گروه بود، گروه را ترک کرد.`,
    "",
    "دسترسی او به تکالیف این گروه گرفته شد.",
  ];
}

export function teacherRemovedLines(fullName) {
  return [
    `دسترسی «${esc(fullName)}» به تکالیف این گروه گرفته شد.`,
    "",
    "او دیگر معلم این گروه نیست.",
  ];
}

export function groupBotRemovedLines(title) {
  return [
    `بات از گروه «${esc(title)}» خارج شد.`,
    "دسترسی اعضای گروه گرفته شد و یادآورهای آن لغو شد.",
    "با افزودن دوبارهٔ بات به گروه، گروه به‌صورت خودکار فعال می‌شود.",
  ];
}

export function groupForgottenLines(title) {
  return [
    `گروه «${esc(title)}» غیرفعال شد.`,
    "دسترسی اعضا گرفته شد و یادآورهای گروه لغو شد.",
    "برای فعال‌کردن دوبارهٔ گروه، این دستور را در گروه بفرستید:",
    "<code>/setup</code>",
  ];
}

export const ADMINS_NO_GROUPS_LINES = [
  "برای مدیریت معلم‌ها باید در یک گروه معلم ثبت شده باشید.",
  "اگر ادمین گروه هستید، این دستور را در همان گروه بفرستید تا به‌عنوان معلم ثبت شوید:",
  "<code>/add_member</code>",
];

export const ADMINS_NO_ACCESS_ALERT = "برای مدیریت این گروه باید معلم آن باشید.";

export const ADMINS_OWNER_ONLY_ALERT = "تغییر نقش‌ها فقط در اختیار مدیر اصلی گروه است.";

export function adminsMenuLines(count) {
  return [
    "<b>مدیریت معلم‌های گروه</b>",
    `شما در ${count} گروه معلم هستید.`,
    "برای مدیریت، گروه موردنظر را انتخاب کنید:",
  ];
}

export function adminsGroupLines(title, count) {
  return [
    `<b>${esc(title)}</b>`,
    "",
    `${count} معلم در این گروه.`,
  ];
}

export function adminsOwnerLine(name) {
  return `مدیر اصلی: ${esc(name)}`;
}

export function adminsTeacherLine(name) {
  return `معلم: ${esc(name)}`;
}

export function adminsGroupReadOnlyLines(title, count) {
  return [
    ...adminsGroupLines(title, count),
    "تغییر نقش‌ها فقط در اختیار مدیر اصلی گروه است.",
  ];
}

export const ADMINS_NO_TEACHERS_LINES = [
  "در این گروه هنوز معلمی ثبت نشده است.",
  "برای معلم‌کردن یکی از اعضا، از دکمه‌های زیر یک نفر را انتخاب کنید:",
];

export function adminsStudentsLines(title, count) {
  return [
    `<b>${esc(title)}</b>`,
    `${count} عضو دیگر در این گروه هستند.`,
    "برای دادن نقش معلم، روی نام فرد بزنید:",
  ];
}

export const ADMINS_NO_STUDENTS_LINES = [
  "همهٔ اعضای این گروه معلم هستند.",
  "عضو دیگری برای دادن نقش معلم وجود ندارد.",
];

export function adminsDemoteLabel(name) {
  return `تنزل نقش ${name}`;
}

export function adminsMakeOwnerLabel(name) {
  return `دسترسی کامل: ${name}`;
}

export function adminsRemoveOwnerLabel(name) {
  return `برداشتن دسترسی کامل: ${name}`;
}

export function adminsPromoteLabel(name) {
  return `معلم شود: ${name}`;
}

export function adminsOwnerGivenLines(name) {
  return [`دسترسی کامل به «${esc(name)}» داده شد.`];
}

export const ADMINS_PROMOTE_MORE_LABEL = "افزودن معلم";
export const ADMINS_BACK_LABEL = "برگشت به فهرست گروه‌ها";

export function groupDeletedLines(title) {
  return [`گروه «${esc(title)}» و همهٔ سوابقش برای همیشه پاک شد.`];
}

export function syncDoneLines({ checked, removed, remaining, botIsAdmin = true }) {
  const lines = ["<b>بررسی اعضای گروه انجام شد</b>"];
  lines.push(`اعضای بررسی‌شده: ${checked}`);
  lines.push(`دسترسی‌های گرفته‌شده: ${removed}`);
  if (remaining > 0) {
    lines.push(`${remaining} عضو دیگر در اجرای بعدی بررسی می‌شود.`);
  }
  if (!botIsAdmin) {
    lines.push("برای بررسی کامل، بات را ادمین گروه کنید.");
  }
  return lines;
}

export function syncSweepLines({ checked, alive, gone, removed, membersChecked, remaining }) {
  const lines = ["<b>پویش گروه‌ها و اعضا انجام شد</b>"];
  lines.push(`گروه‌های بررسی‌شده: ${checked}`);
  lines.push(`گروه‌های فعال: ${alive}`);
  lines.push(`گروه‌های حذف‌شده از تلگرام: ${gone}`);
  lines.push(`اعضای بررسی‌شده: ${membersChecked}`);
  lines.push(`دسترسی‌های گرفته‌شده: ${removed}`);
  if (gone > 0) {
    lines.push("گروه‌های حذف‌شده غیرفعال شدند؛ برای پاک‌کردن کامل، از دکمهٔ زیر استفاده کنید.");
  }
  if (remaining > 0) {
    lines.push(`${remaining} گروه دیگر در اجرای بعدی بررسی می‌شود.`);
  }
  return lines;
}

export function syncGroupGoneLines() {
  return [
    "این گروه دیگر در تلگرام وجود ندارد و غیرفعال شد.",
    "دسترسی اعضا و یادآورهای آن گروه لغو شد.",
  ];
}

export function adminsPurgeLabel(name) {
  return `پاک‌کردن کامل: ${name}`;
}

export function syncPurgeConfirmLines(title) {
  return [
    `<b>پاک‌کردن کامل «${esc(title)}»</b>`,
    "",
    "همهٔ تکالیف‌ها، تحویل‌ها، واژگان‌ها و سوابق این گروه برای همیشه پاک می‌شود.",
    "",
    "این کار برگشت‌پذیر نیست. برای ادامه، پاک‌کردن را تأیید کنید.",
  ];
}

export function syncPurgeDoneLines(title) {
  return [`اطلاعات گروه «${esc(title)}» برای همیشه پاک شد.`];
}

export const SYNC_PURGE_CANCELED_LINES = ["عملیات پاک‌کردن لغو شد و هیچ اطلاعاتی حذف نشد."];

export const SYNC_PURGE_NOT_ALLOWED_ALERT = "پاک‌کردن این گروه برای شما مجاز نیست.";

export const SYNC_PURGE_CONFIRM_LABEL = "بله، پاک کن";
export const SYNC_PURGE_CANCEL_LABEL = "نه، پاک نکن";


export const TITLE_PROMPT_LINES = ["برای ساخت تکلیف، عنوان آن را بنویسید:"];

export const NO_ADMIN_GROUP_LINES = [
  "برای ساخت تکلیف باید در یک گروه معلم ثبت شده باشید.",
  "بات را به گروه اضافه و ادمین کنید، سپس این دستور را در گروه بفرستید:",
  "<code>/setup</code>",
];

export const NEW_ASSIGN_DENIED_LINES = [
  "فقط معلم‌ها می‌توانند تکلیف بسازند.",
  "برای دیدن تکالیف خودتان از این دستور استفاده کنید:",
  "<code>/today</code>",
];

export const CHOOSE_GROUP_LINES = ["برای ساخت تکلیف، گروه مقصد را انتخاب کنید:"];

export function groupChosenLines(title) {
  return [`گروه مقصد: <b>${esc(title || "بی‌نام")}</b>`, ...TITLE_PROMPT_LINES];
}

export const ASK_DESCRIPTION_LINES = [
  "توضیح تکلیف را بنویسید. برای خالی‌گذاشتن توضیح:",
  "<code>/skip</code>",
];

export const TITLE_IS_COMMAND_LINES = [
  "عنوان تکلیف باید متن باشد، نه دستور.",
  "یک عنوان بنویسید.",
  "برای لغو ساخت تکلیف:",
  "<code>/cancel</code>",
];

export const ASK_FILE_LINES = [
  "برای افزودن فایل تمرین، عکس یا فایل را بفرستید. برای ادامه بدون فایل:",
  "<code>/skip</code>",
];

export const DESCRIPTION_IS_COMMAND_LINES = [
  "توضیح تکلیف باید متن باشد، نه دستور.",
  "توضیح را بنویسید یا برای خالی‌گذاشتن آن:",
  "<code>/skip</code>",
  "برای لغو ساخت تکلیف:",
  "<code>/cancel</code>",
];

export const ASK_MONTH_LINES = ["برای تعیین بازهٔ تکلیف، ماه را انتخاب کنید:"];

export const REMIND_FILE_STEP_LINES = [
  "برای افزودن فایل تمرین، عکس یا فایل را بفرستید.",
  "برای ادامه بدون فایل:",
  "<code>/skip</code>",
];

export function monthChosenLines(monthLabel, year) {
  return [`ماه: <b>${esc(monthLabel)} ${esc(year)}</b>`, "", "روز <b>شروع</b> را انتخاب کنید:"];
}

export function startDayChosenLines(monthLabel, year, startDay) {
  return [
    `ماه: <b>${esc(monthLabel)} ${esc(year)}</b>`,
    `شروع: روز ${esc(startDay)}`,
    "",
    "روز <b>پایان</b> را انتخاب کنید:",
  ];
}

export function rangeChosenLines(rangeLabel) {
  return [
    `<b>بازهٔ تکلیف:</b> ${esc(rangeLabel)}`,
    "برای تعیین زمان یادآوری، چند گزینه را انتخاب کنید.",
    "پس از انتخاب، دکمهٔ «تأیید بازه‌ها» را بزنید.",
  ];
}

export function assignmentPreviewLines({ title, description, attachment, rangeLabel, slotsLabel, days }) {
  return [
    "<b>پیش‌نمایش تکلیف</b>",
    `• عنوان: ${esc(title || "—")}`,
    `• توضیح: ${esc(description || "—")}`,
    `• پیوست: ${esc(attachment)}`,
    `• بازه: ${esc(rangeLabel)}`,
    `• یادآوری: ${esc(slotsLabel)}`,
    `• تعداد روز: ${esc(days)}`,
    "پس از تأیید، تکلیف در گروه اعلام می‌شود.",
  ];
}

export const PUBLISHING_LINES = ["تکلیف در حال انتشار در گروه است..."];

export function fileAttachmentLabel(fileType) {
  if (fileType === "photo") return "عکس";
  if (fileType === "document") return "فایل";
  return "بدون فایل";
}

export function assignmentPublishedLines({ groupLabel, title, rangeLabel, slotsLabel, reminderCount }) {
  return [
    "<b>تکلیف با موفقیت در گروه منتشر شد</b>",
    `گروه: ${esc(groupLabel)}`,
    `عنوان: ${esc(title)}`,
    `بازه: ${esc(rangeLabel)}`,
    `یادآوری: ${esc(slotsLabel)}`,
    `تعداد یادآورهای زمان‌بندی‌شده: ${esc(reminderCount)}`,
  ];
}

export function assignmentNotPublishedLines(title) {
  return [
    "<b>تکلیف ساخته شد، اما اعلام در گروه انجام نشد</b>",
    `عنوان: ${esc(title)}`,
    "بررسی کنید که بات در گروه حضور دارد و اجازهٔ ارسال پیام دارد.",
  ];
}

export const ASSIGN_CANCELLED_LINES = ["ساخت تکلیف لغو شد."];

export const WIZARD_EXPIRED =
  "نشست ساخت تکلیف منقضی شده است. برای شروع دوباره /new_assign را بفرستید.";
export const SESSION_EXPIRED = "این نشست منقضی شده است. عملیات را دوباره از ابتدا آغاز کنید.";
export const INVALID_CALLBACK_DATA = "این دکمه یا درخواست معتبر نیست.";
export const GROUP_NOT_FOUND = "گروه انتخاب‌شده پیدا نشد.";
export const INVALID_RANGE = "بازهٔ انتخاب‌شده معتبر نیست.";
export const INVALID_RANGE_RETRY =
  "بازهٔ انتخاب‌شده معتبر نیست. برای ساخت دوبارهٔ تکلیف /new_assign را بفرستید.";
export const PICK_AT_LEAST_ONE_SLOT = "برای ادامه، دست‌کم یک زمان یادآوری انتخاب کنید.";

export function maxQuestionsNote(max) {
  return `بیشترین تعداد سؤال ${max} است.`;
}

export function selectedSlotsNote(labels) {
  return `انتخاب‌شده: ${esc(labels)}`;
}

export function selectedCountNote(count) {
  return `انتخاب‌شده: ${count}`;
}


export const NO_ASSIGNMENT_TO_SEND_LINES = [
  "برای ارسال تکلیف، ابتدا باید یک تکلیف فعال داشته باشید.",
  "برای دیدن تکالیف فعال:",
  "<code>/today</code>",
];

export function sendPickHeaderLines() {
  return ["<b>تکلیف موردنظر را برای تحویل انتخاب کنید</b>"];
}

export const ALL_ASSIGNMENTS_BUSY_LINES = [
  "همهٔ تکالیف فعال قبلاً تحویل داده شده‌اند یا در حال بررسی هستند.",
  "برای دیدن وضعیت تکالیف:",
  "<code>/today</code>",
];

export const PICK_ASSIGNMENT_HINT_LINES = ["برای ادامه، تکلیف موردنظر را از دکمه‌های زیر انتخاب کنید."];

export const SEND_CANCELLED_LINES = ["انتخاب تکلیف و عملیات ارسال لغو شد."];
export const ASSIGNMENT_NOT_FOUND = "تکلیف انتخاب‌شده پیدا نشد.";
export const SUBMISSION_NOT_FOUND = "تحویل انتخاب‌شده پیدا نشد.";

export function assignmentOccupiedLines(statusLabel) {
  return [
    `این تکلیف در وضعیت «${esc(statusLabel)}» است و امکان ارسال دوباره ندارد.`,
    "برای دیدن وضعیت تکالیف:",
    "<code>/today</code>",
  ];
}

export function assignmentChosenLines(title) {
  return [
    `<b>تکلیف انتخاب‌شده:</b> ${esc(title)}`,
    "حالا عکس یا فایل تمرین را همین‌جا بفرستید.",
    "برای لغو ارسال:",
    "<code>/cancel</code>",
  ];
}

export const PICK_ASSIGNMENT_FIRST_LINES = [
  "برای ارسال فایل، ابتدا تکلیف موردنظر را از دکمه‌ها انتخاب کنید.",
];
export const REMIND_SEND_FILE_LINES = [
  "برای تکمیل ارسال، عکس یا فایل تمرین را بفرستید.",
  "برای لغو ارسال:",
  "<code>/cancel</code>",
];

export const NO_ASSIGNMENT_TO_SUBMIT_LINES = [
  "برای تحویل فایل، ابتدا باید یک تکلیف فعال داشته باشید.",
  "برای دیدن تکالیف فعال:",
  "<code>/today</code>",
];

export const ALL_ASSIGNMENTS_BUSY_TODAY_LINES = [
  "همهٔ تکالیف فعال قبلاً تحویل داده شده‌اند یا در حال بررسی هستند.",
  "برای دیدن وضعیت تکالیف:",
  "<code>/today</code>",
];

export const MULTIPLE_OPEN_ASSIGNMENTS_LINES = [
  "چند تکلیف فعال دارید؛ برای انتخاب تکلیف موردنظر از این دستور استفاده کنید:",
  "<code>/send_assignment</code>",
];

export const DEADLINE_PASSED_LINES = ["مهلت تحویل این تکلیف تمام شده است."];
export const DUPLICATE_SUBMISSION_LINES = [
  "همین تکلیف قبلاً ارسال شده است و ارسال دوبارهٔ آن ثبت نشد.",
  "برای دیدن وضعیت تکالیف:",
  "<code>/today</code>",
];

export function submissionSentToTeacherLines(title) {
  return [`فایل تکلیف <b>${esc(title)}</b> ثبت شد و برای بررسی معلم ارسال گردید.`];
}

export const FILE_UNAVAILABLE_LINES = [
  "فایل تحویل از تلگرام دریافت نشد، اما ارسال شما ثبت شده است.",
  "برای ارسال دوبارهٔ فایل:",
  "<code>/send_assignment</code>",
];

export const AI_UNAVAILABLE_LINES = [
  "بررسی خودکار این تکلیف انجام نشد، اما فایل شما ثبت شده است.",
  "برای ارسال دوباره و بررسی جدید:",
  "<code>/send_assignment</code>",
];

export function submissionReviewedLines(summary) {
  return [
    "<b>بررسی اولیهٔ تکلیف انجام شد</b>",
    "",
    "<b>خلاصه:</b>",
    esc(summary),
    "",
    "برای سنجش فهم، امتحان را بگیرید یا آن را رد کنید.",
  ];
}

export function examSkippedLines() {
  return [
    "امتحان رد شد.",
    "فایل تکلیف برای بررسی معلم ثبت شده است.",
  ];
}

export function examIntroLines(maxQuestionsFa) {
  return [
    "<b>امتحان کوتاه</b>",
    "برای سنجش فهم، تعداد سؤال‌ها را انتخاب کنید:",
    `حداکثر ${maxQuestionsFa} سؤال.`,
  ];
}

export function examCountChosenLines(countFa) {
  return [`<b>${countFa} سؤال</b>`, "برای تنظیم دشواری، سطح سؤال‌ها را انتخاب کنید:"];
}

export const BUILDING_QUESTIONS_LINES = ["سؤال‌های امتحان از روی فایل شما ساخته می‌شوند..."];

export const BUILD_QUESTIONS_FAILED_LINES = [
  "ساخت سؤال‌ها انجام نشد.",
  "کمی بعد دوباره تلاش کنید.",
];

export const HOMEWORK_FILE_REJECTED_LINES = [
  "فایل تمرین به‌درستی خوانده نشد.",
  "برای ساخت امتحان، عکس یا PDF واضح‌تری بفرستید.",
];

export const HOMEWORK_FILE_MISSING_LINES = [
  "فایل تمرین موردنظر پیدا نشد.",
  "برای ساخت امتحان، فایل را دوباره بفرستید.",
];

export const QUESTION_NOT_FOUND = "سؤال انتخاب‌شده پیدا نشد.";

export const APPROVED_CANNOT_RETURN = "این تکلیف تأیید شده و دیگر قابل برگشت نیست.";
export const ALREADY_RETURNED = "این تحویل قبلاً برای اصلاح برگشت داده شده است.";

export const FEEDBACK_REJECTED_LINES = [
  "تحویل برای اصلاح برگشت داده شد.",
  "برای ارسال نسخهٔ اصلاح‌شده:",
  "<code>/send_assignment</code>",
];

export const INVALID_CHOICE = "گزینهٔ انتخاب‌شده معتبر نیست.";
export const ANSWER_RECORDED = "پاسخ شما ثبت شد.";
export const ALREADY_ANSWERED = "پاسخ این سؤال قبلاً ثبت شده است.";

export const AUTO_APPROVED_SUFFIX = "این تکلیف به‌صورت خودکار تأیید شد.";
export const AWAITING_TEACHER_SUFFIX =
  "پس از تأیید معلم، وضعیت آن در <code>/today</code> نمایش داده می‌شود.";


export const NO_REVIEW_ACCESS_LINES = ["برای بررسی تکالیف باید معلم یکی از گروه‌ها باشید."];
export const NO_PENDING_REVIEW_LINES = ["در حال حاضر تکلیفی در انتظار بررسی وجود ندارد."];
export const NO_PENDING_REVIEW_ALERT = "تکلیفی در انتظار بررسی وجود ندارد.";

export function pendingReviewHeaderLines(count) {
  return [`<b>${count} تکلیف در انتظار بررسی</b>`];
}

export function reviewGroupMenuLines(count) {
  return [
    `<b>${count} تکلیف در انتظار بررسی</b>`,
    "برای بررسی، گروه موردنظر را انتخاب کنید:",
  ];
}

export function reviewGroupHeaderLines(title, count) {
  return [`<b>${esc(title)}</b>`, "", ...pendingReviewHeaderLines(count)];
}

export function reviewGroupButtonLabel(title, pending) {
  return `${title} (${pending})`;
}

export function reviewMorePendingLines(remaining) {
  return [`و ${remaining} تحویل دیگر در صف است.`];
}

export const NO_REVIEW_ACCESS_ALERT = "برای بررسی این تکلیف دسترسی ندارید.";
export const SAME_REVIEW_STATUS = "این تحویل هم‌اکنون همین وضعیت را دارد.";
export const REVIEW_APPROVED_NOTE = "تکلیف تأیید شد.";
export const REVIEW_REVISION_NOTE = "تکلیف برای اصلاح برگشت داده شد.";

export const STUDENT_APPROVED_LINES = [
  "تکلیف شما تأیید شد.",
  "وضعیت تأییدشده در <code>/today</code> نمایش داده می‌شود.",
];

export const STUDENT_REVISION_LINES = [
  "تکلیف شما نیاز به اصلاح دارد.",
  "برای ارسال نسخهٔ اصلاح‌شده:",
  "<code>/send_assignment</code>",
];


export const DELETE_TITLE_ALL = "حذف تکالیف برای همهٔ اعضا";

export function deleteMenuLines({ itemCount, approvedCount }) {
  const lines = [`<b>${DELETE_TITLE_ALL}</b>`, `تعداد موارد: ${itemCount}`];
  if (approvedCount > 0) lines.push(`تأییدشده: ${approvedCount}`);
  lines.push("این حذف برای همهٔ اعضا انجام می‌شود و برگشت‌پذیر نیست.");
  lines.push("روش حذف را انتخاب کنید:");
  return lines;
}

export const NOTHING_TO_DELETE = "تکلیف یا تحویلی برای حذف وجود ندارد.";
export const DELETE_CANCELLED_LINES = ["عملیات حذف لغو شد."];
export const DELETE_ALL_ONLY_TEACHERS =
  "حذف تکالیف برای همهٔ اعضا فقط توسط معلم‌ها انجام می‌شود.";
export const NOTHING_TO_DELETE_ITEMS = "موردی برای حذف وجود ندارد.";
export const NOTHING_SELECTED = "برای حذف، دست‌کم یک مورد را انتخاب کنید.";
export const NO_APPROVED_ITEMS = "تکلیف تأییدشده‌ای برای حذف وجود ندارد.";

export function deleteManualHeaderLines(title) {
  return [
    `<b>انتخاب دستی — ${esc(title)}</b>`,
    "موارد موردنظر را انتخاب کنید، سپس دکمهٔ «حذف تکالیف انتخاب‌شده» را بزنید.",
  ];
}

export const DELETE_SCOPE_ALL_NOTE = "این حذف برای همهٔ اعضا انجام می‌شود و برگشت‌پذیر نیست.";

export function deleteConfirmLines(count, scopeNote) {
  return [`<b>${count} مورد</b> حذف می‌شود.`, scopeNote, "برای ادامه، حذف را تأیید کنید."];
}

export function deleteApprovedConfirmLines(count) {
  return [
    `<b>${count} مورد تأییدشده</b> حذف می‌شود.`,
    "این موارد دیگر در <code>/today</code> نمایش داده نمی‌شوند.",
    "برای ادامه، حذف را تأیید کنید.",
  ];
}

export function deleteAllConfirmLines(count, scopeNote) {
  return [`<b>همهٔ ${count} مورد</b> حذف می‌شود.`, scopeNote, "برای ادامه، حذف را تأیید کنید."];
}

export const NOTHING_DELETED = "هیچ موردی حذف نشد.";

export function deleteAllDoneLines(count) {
  return [
    `<b>${count} تکلیف</b> برای همهٔ اعضا حذف شد.`,
    "برای دیدن وضعیت فعلی:",
    "<code>/today</code>",
  ];
}


export function vocabListItemLines(word, translation, cardId) {
  return [`• <b>${esc(word)}</b> — ${esc(translation)}  /del_vocab_${cardId}`];
}

export function vocabCardLines(word, translation, exampleEn, exampleFa) {
  const text = `<b>${esc(word)}</b>\n${esc(translation)}`;
  if (exampleEn) {
    return [`${text}\n\n${esc(exampleEn)}` + (exampleFa ? `\n${esc(exampleFa)}` : "")];
  }
  if (exampleFa) return [`${text}\n${esc(exampleFa)}`];
  return [text];
}

export function vocabShowItemLines(word, translation) {
  return `• <b>${esc(word)}</b> — ${esc(translation)}`;
}


export const BTN_OPEN_APP = "Open";
export const BTN_PUBLISH_ALL = "انتشار در گروه";
export const BTN_CANCEL = "لغو";
export const BTN_DELETE_CONFIRM = "بله، حذف کن";
export const BTN_CONFIRM_SLOTS = "تأیید بازه‌ها";
export const BTN_SKIP_EXAM = "رد کردن امتحان";
export const BTN_FIX = "نیاز به اصلاح";
export const BTN_PICK_MANUAL = "انتخاب تکلیف‌ها";
export const BTN_DELETE_APPROVED = "حذف تکالیف تأییدشده";
export const BTN_DELETE_ALL = "حذف همهٔ تکالیف";
export const BTN_DELETE_SELECTED = "حذف تکالیف انتخاب‌شده";
export const BTN_GOT_IT = "متوجه شدم";
export const BTN_APPROVE = "تأیید";
export const BTN_NEEDS_FIX = "نیاز به اصلاح";
export const BTN_REVIEW_BACK = "بازگشت به گروه‌ها";
export const BTN_TEACHER = "معلم";
export const BTN_STUDENT = "شاگرد";
export const BTN_PERSIAN = "فارسی";
export const BTN_ENGLISH = "English";

export function btnQuestionCount(count) {
  return `${count} سؤال`;
}


export const LIST_SEPARATOR = "، ";

export function roleLabel(role) {
  if (role === "owner") return "مدیر اصلی";
  if (role === "admin") return "معلم";
  if (role === "member") return "شاگرد";
  return role;
}

export function statusLabel(status) {
  if (status === null || status === undefined) return "تحویل نشده";
  if (status === "pending") return "در حال بررسی هوش مصنوعی";
  if (status === "in_review") return "در دست بررسی";
  if (status === "approved") return "تأیید شده";
  if (status === "revision") return "نیاز به اصلاح";
  if (status === "failed") return "بررسی ناموفق";
  return status;
}

export function slotLabel(key) {
  if (key === "morning") return "صبح";
  if (key === "noon") return "ظهر";
  if (key === "afternoon") return "بعد از ظهر";
  if (key === "evening") return "شب";
  return key;
}

export function levelLabel(level) {
  if (level === "n5") return "مقدماتی (N5)";
  if (level === "n4") return "پایه (N4)";
  if (level === "n3") return "متوسط (N3)";
  if (level === "n2") return "پیشرفته (N2)";
  if (level === "n1") return "بسیار پیشرفته (N1)";
  return level;
}

const GREGORIAN_MONTHS_FA = {
  1: "ژانویه",
  2: "فوریه",
  3: "مارس",
  4: "آوریل",
  5: "مه",
  6: "ژوئن",
  7: "ژوئیه",
  8: "اوت",
  9: "سپتامبر",
  10: "اکتبر",
  11: "نوامبر",
  12: "دسامبر",
};

export function monthName(month) {
  return GREGORIAN_MONTHS_FA[Number(month)] ?? String(month);
}

export function rangeOneDayLabel(month, day) {
  return `${month} — روز ${day}`;
}

export function rangeDaysLabel(month, startDay, endDay) {
  return `${month} — از روز ${startDay} تا روز ${endDay}`;
}


export function examQuestionHeader(number, total) {
  return `<b>سؤال ${number} از ${total}</b>`;
}

export const EXAM_CHOOSE_OPTION = "گزینهٔ درست را انتخاب کنید:";
export const EXAM_FINISHED = "<b>امتحان تمام شد.</b>";

export function examScoreLine(correct, total) {
  return `نمرهٔ شما: ${correct} از ${total}`;
}

export const EXAM_PERFECT = "همهٔ پاسخ‌ها را درست دادید. آفرین!";
export const EXAM_REVIEW_TITLE = "<b>سؤال‌هایی که باید مرور کنید:</b>";

export function examReviewHeading(number) {
  return `<b>سؤال ${number}:</b>`;
}

export function examYourAnswer(answer) {
  return `پاسخ شما: ${answer}`;
}

export function examCorrectAnswer(answer) {
  return `پاسخ درست: ${answer}`;
}

export function examHint(hint) {
  return `راهنما: ${hint}`;
}


export function reminderHeader(slotKey) {
  if (slotKey === "morning") return "<b>صبح بخیر</b>";
  if (slotKey === "noon") return "<b>یادآور ظهر</b>";
  if (slotKey === "afternoon") return "<b>یادآور بعد از ظهر</b>";
  if (slotKey === "evening") return "<b>یادآور شب</b>";
  return "<b>یادآور تکلیف</b>";
}

export function reminderBody(slotKey) {
  if (slotKey === "morning") return ["امروز هم یک قدم به هدف خود نزدیک‌تر می‌شوید."];
  if (slotKey === "noon") return ["هنوز برای تکلیف امروز وقت دارید."];
  if (slotKey === "afternoon") return ["روز در حال تمام‌شدن است؛ تکلیف شما هنوز باقی مانده است."];
  if (slotKey === "evening") return ["این آخرین یادآور امروز است. تکلیف را امشب انجام دهید."];
  return ["تکلیف خود را فراموش نکنید."];
}

export const REMINDER_TITLE = "<b>عنوان:</b>";
export const REMINDER_DESCRIPTION = "<b>توضیحات:</b>";
export const REMINDER_RANGE = "<b>بازه:</b>";
export const REMINDER_SEND_FILE = "عکس یا فایل تکلیف را همین‌جا ارسال کنید.";
export const REMINDER_GROUP_NO_MEMBERS = "هنوز هیچ عضوی برای این گروه ثبت نشده است.";
export const REMINDER_GROUP_ALL_DONE = "همهٔ اعضا تکلیف را تحویل داده‌اند. خوب بود.";

export function reminderGroupPending(pending, total) {
  return `${pending} نفر از ${total} نفر هنوز تحویل نداده‌اند.`;
}


export const TODAY_RANGE_LINE = "   بازه: {range}";
export const TODAY_SLOTS_LINE = "   یادآوری: {slots}";
export const TODAY_STATUS_LINE = "   وضعیت: {status}";
export const GROUP_MEMBERS_LINE = "   اعضا: {count} نفر";
export const GROUP_SUBMITTED_LINE = "   • {title}: {done}/{expected} نفر تحویل داده‌اند";
export const NO_USERNAME = "بدون یوزرنیم";
export const ROLE_ADMIN_SUFFIX = "      (معلم)";
export const ROLE_OWNER_SUFFIX = "      (مدیر اصلی)";
export const MEMBER_AFTER_ADD_NOTE = "پس از اضافه‌شدن، تکالیف فعال گروه در این بخش دیده می‌شود.";
export const EXAM_STATUS_LINE = "وضعیت تکلیف: {status}";
export const DELETE_ITEM_APPROVED_SUFFIX = " — تأییدشده";
export const TEACHER_NOTE_LINE = "یادداشت معلم: {note}";
export const ATTACHMENT_CAPTION = "<b>پیوست تکلیف:</b> {title}";
export const ATTACHMENT_GROUP_LINE = "<b>گروه:</b> {group}";

export function groupFallbackTitle(groupId) {
  return `گروه ${groupId}`;
}

export function setRolePickLine(name) {
  return `نقش «${esc(name)}» را انتخاب کنید:`;
}
