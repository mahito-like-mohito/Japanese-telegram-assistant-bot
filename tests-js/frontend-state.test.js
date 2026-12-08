import test from "node:test";
import assert from "node:assert/strict";

import { findAll, installDom, jsonResponse, StubNode } from "./helpers/dom.js";

const { document, body } = installDom();

const { isOnline, onOnlineChange, setOnline } = await import(
  "../webapp/static/js/net.js"
);
const { setLocale, t, timeAgo } = await import("../webapp/static/js/i18n/index.js");
const { resolveLocale } = await import("../webapp/static/js/store.js");

test("the online state tells the listeners when the connection is lost", () => {
  setOnline(true);
  const seen = [];
  const stop = onOnlineChange((value) => seen.push(value));

  setOnline(false);
  assert.equal(isOnline(), false);
  setOnline(true);
  assert.equal(isOnline(), true);

  setOnline(true);
  assert.deepEqual(seen, [false, true]);

  stop();
  setOnline(false);
  assert.deepEqual(seen, [false, true], "the listener was not removed");
  setOnline(true);
});

test("the locale falls back to the backend default when the user has none", () => {
  assert.equal(resolveLocale({ locale: "en" }, "fa"), "en");
  assert.equal(resolveLocale({ locale: null }, "en"), "en");
});

test("the time ago text follows the language of the user", () => {
  setLocale("fa");
  const now = Date.now();
  assert.equal(timeAgo(now, now), "همین حالا");
  assert.equal(timeAgo(now - 5 * 60_000, now), "۵ دقیقه پیش");
  assert.equal(timeAgo(now - 3 * 3_600_000, now), "۳ ساعت پیش");
  assert.equal(timeAgo(now - 2 * 86_400_000, now), "۲ روز پیش");

  setLocale("en");
  assert.equal(timeAgo(now, now), "just now");
  assert.equal(timeAgo(now - 5 * 60_000, now), "5 min ago");
  assert.equal(timeAgo(now - 3 * 3_600_000, now), "3 h ago");
  assert.equal(timeAgo(now - 2 * 86_400_000, now), "2 d ago");
  setLocale("fa");
});

test("the Persian JLPT labels match the canonical bands", async () => {
  const { MESSAGES } = await import("../webapp/static/js/i18n/messages.js");

  assert.equal(MESSAGES.fa["level.n5"], "مقدماتی (N5)");
  assert.equal(MESSAGES.fa["level.n4"], "پایه (N4)");
  assert.equal(MESSAGES.fa["level.n3"], "متوسط (N3)");
  assert.equal(MESSAGES.fa["level.n2"], "پیشرفته (N2)");
  assert.equal(MESSAGES.fa["level.n1"], "بسیار پیشرفته (N1)");
});

test("both languages have the same keys", async () => {
  const { MESSAGES } = await import("../webapp/static/js/i18n/messages.js");
  const fa = Object.keys(MESSAGES.fa).sort();
  const en = Object.keys(MESSAGES.en).sort();
  assert.deepEqual(
    fa.filter((key) => !en.includes(key)),
    [],
    "the Persian table has keys the English table does not",
  );
  assert.deepEqual(
    en.filter((key) => !fa.includes(key)),
    [],
    "the English table has keys the Persian table does not",
  );
});

test("the search box keeps the focus while the list is refreshed", async () => {
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(url);
    if (url.startsWith("/api/vocab/stats")) return jsonResponse({ total: 0 });
    return jsonResponse({
      items: [{ id: 1, word_en: "cat", translation_fa: "گربه", interval_days: 1 }],
      total: 1,
      due: 0,
    });
  };

  const { render } = await import("../webapp/static/js/views/vocab.js");
  const view = new StubNode("div");
  body.append(view);
  await render(view);

  const input = findAll(view, "input").find(
    (node) => node.attributes["aria-label"] === t("vocab.searchPlaceholder"),
  );
  assert.ok(input, "the search box was not rendered");

  input.focus();
  input.value = "cat";
  input.dispatch("input", { target: input });

  await new Promise((resolve) => setTimeout(resolve, 400));

  assert.ok(seen.some((url) => url.includes("q=cat")), "the search was not sent");
  assert.equal(document.activeElement, input, "the focus was lost");
  assert.equal(findAll(view, "input")[0], input, "the search box was rebuilt");
  assert.equal(input.value, "cat", "the typed text was lost");
});

test("the add form keeps what the student typed when the list refreshes", async () => {
  globalThis.fetch = async (url) => {
    if (url.startsWith("/api/vocab/stats")) return jsonResponse({ total: 0 });
    return jsonResponse({ items: [], total: 0, due: 0 });
  };

  const { render } = await import("../webapp/static/js/views/vocab.js");
  const view = new StubNode("div");
  body.append(view);
  await render(view);

  const inputs = findAll(view, "input");
  const word = inputs.find(
    (node) => node.attributes["aria-label"] === t("vocab.wordPlaceholder"),
  );
  assert.ok(word, "the add form was not rendered");

  word.focus();
  word.value = "cat";
  word.dispatch("input", { target: word });

  await new Promise((resolve) => setTimeout(resolve, 400));

  assert.equal(word.value, "cat", "the typed word was lost");
  assert.equal(document.activeElement, word, "the focus was lost");
});
