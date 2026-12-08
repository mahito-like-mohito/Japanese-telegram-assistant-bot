
export const LOCALES = ["fa", "en"];
export const DEFAULT = "fa";

export const MESSAGES = {
  fa: {
    choose_lang: "برای تغییر زبان رابط، یکی از گزینه‌ها را انتخاب کنید:",
    lang_set_fa: "زبان رابط روی فارسی تنظیم شد.",
    lang_set_en: "زبان رابط روی انگلیسی تنظیم شد.",
    vocab_title: "واژگان من",
    vocab_empty:
      "فهرست واژگان شما خالی است.\n" +
      "برای افزودن واژه، از این الگو استفاده کنید:\n" +
      "<code>/vocab_add واژه | معنی</code>",
    vocab_review_empty: "در حال حاضر واژه‌ای برای مرور ندارید.",
    vocab_added: "واژهٔ «{word}» به فهرست شما اضافه شد.",
    vocab_deleted: "واژه از فهرست شما حذف شد.",
    vocab_due_reminder:
      "📚 {n} واژه برای مرور امروز آماده است.\n" +
      "برای شروع مرور:\n<code>/vocab_review</code>",
    vocab_add_usage:
      "برای افزودن واژه، واژه و معنی را با | جدا کنید:\n" +
      "<code>/vocab_add واژه | معنی | [مثال ژاپنی] | [مثال فارسی]</code>\n" +
      "نمونه:\n" +
      "<code>/vocab_add 学校（がっこう） | مدرسه | 学校へ行きます。</code>",
    vocab_word_translation_required:
      "برای افزودن واژه، هم واژه و هم معنی را بنویسید:\n" +
      "<code>/vocab_add واژه | معنی</code>",
    vocab_list_header: "<b>{title}</b> — {count} واژه — مرور امروز: {due}",
    vocab_list_footer:
      "برای مرور فاصله‌دار واژگان:\n<code>/vocab_review</code>\n" +
      "برای حذف یک واژه:\n<code>/vocab_del id</code>",
    vocab_del_usage:
      "برای حذف واژه، شناسهٔ آن را بعد از دستور بنویسید:\n" +
      "<code>/vocab_del id</code>",
    vocab_not_found: "واژه‌ای با این شناسه پیدا نشد.",
    vocab_show_header: "<b>واژگان پیشنهادی این تمرین</b>",
    vocab_show_footer: "برای مرور این واژگان:\n<code>/vocab_review</code>",
    vocab_show_not_found: "برای این تحویل واژه‌ای پیدا نشد.",
    vocab_next_card: "پاسخ شما ثبت شد. کارت بعدی: <b>{word}</b> — {translation}",
    vocab_review_finished: "مرور امروز کامل شد.",
    vocab_suggestion_title: "<b>چند واژهٔ ژاپنی از این تمرین</b>",
    vocab_suggestion_question: "برای افزودن این واژه‌ها به فهرست خود، یک گزینه را انتخاب کنید:",
    vocab_suggestion_add: "بله، به فهرست اضافه کن",
    vocab_suggestion_skip: "نه، اضافه نکن",
    vocab_suggestion_added: "{n} واژه به فهرست شما اضافه شد.",
    vocab_suggestion_skipped: "هیچ واژه‌ای به فهرست شما اضافه نشد.",
    vocab_suggestion_expired: "این پیشنهاد دیگر معتبر نیست؛ برای دریافت پیشنهاد تازه، فایل را دوباره ارسال کنید.",
    vocab_show_button: "واژگان پیشنهادی را ببین",
    vocab_grade_again: "دوباره",
    vocab_grade_hard: "سخت",
    vocab_grade_good: "خوب",
    vocab_grade_easy: "آسان",
  },
  en: {
    choose_lang: "To change the interface language, pick one option:",
    lang_set_fa: "زبان رابط روی فارسی تنظیم شد.",
    lang_set_en: "The interface language is now English.",
    vocab_title: "My Vocabulary",
    vocab_empty:
      "Your vocabulary list is empty.\n" +
      "To add a word, use:\n" +
      "<code>/vocab_add word | meaning</code>",
    vocab_review_empty: "There are no words to review right now.",
    vocab_added: "The word “{word}” was added to your list.",
    vocab_deleted: "The word was removed from your list.",
    vocab_due_reminder:
      "📚 {n} words are ready for today's review.\n" +
      "To start reviewing:\n<code>/vocab_review</code>",
    vocab_add_usage:
      "To add a word, separate the word and meaning with |:\n" +
      "<code>/vocab_add word | meaning | [Japanese example] | [Persian example]</code>\n" +
      "Example:\n" +
      "<code>/vocab_add 学校（がっこう） | school | 学校へ行きます。</code>",
    vocab_word_translation_required:
      "To add a word, provide both the word and its meaning:\n" +
      "<code>/vocab_add word | meaning</code>",
    vocab_list_header: "<b>{title}</b> — {count} words — due today: {due}",
    vocab_list_footer:
      "To review with spaced repetition:\n<code>/vocab_review</code>\n" +
      "To delete one word:\n<code>/vocab_del id</code>",
    vocab_del_usage:
      "To delete a word, put its id after the command:\n" +
      "<code>/vocab_del id</code>",
    vocab_not_found: "No word with that id was found.",
    vocab_show_header: "<b>Suggested words for this assignment</b>",
    vocab_show_footer: "To review these words:\n<code>/vocab_review</code>",
    vocab_show_not_found: "No words were found for this submission.",
    vocab_next_card: "Your answer was saved. Next card: <b>{word}</b> — {translation}",
    vocab_review_finished: "Today's review is complete.",
    vocab_suggestion_title: "<b>Japanese words from this assignment</b>",
    vocab_suggestion_question: "To add these words to your list, pick one option:",
    vocab_suggestion_add: "Yes, add them to my list",
    vocab_suggestion_skip: "No, do not add them",
    vocab_suggestion_added: "{n} words were added to your list.",
    vocab_suggestion_skipped: "No words were added to your list.",
    vocab_suggestion_expired: "This suggestion is no longer valid; send the file again to get a fresh suggestion.",
    vocab_show_button: "See suggested words",
    vocab_grade_again: "Again",
    vocab_grade_hard: "Hard",
    vocab_grade_good: "Good",
    vocab_grade_easy: "Easy",
  },
};

export function normalize(locale) {
  if (LOCALES.includes(locale)) return locale;
  return DEFAULT;
}

export function t(locale, key, kwargs = {}) {
  const loc = normalize(locale);
  const table = MESSAGES[loc] ?? MESSAGES[DEFAULT];
  const template = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key;
  if (!kwargs || Object.keys(kwargs).length === 0) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(kwargs, name) ? String(kwargs[name]) : match,
  );
}

export function localeLines(locale, key, kwargs = {}) {
  return String(t(locale, key, kwargs)).split("\n");
}
