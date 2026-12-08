// English messages must not receive direction marks because Telegram would reverse them

import test from "node:test";
import assert from "node:assert/strict";

import { esc, isRtlLine, rtl, rtlBlock, truncateCaption, RLM } from "../tgcloud/lib/text.js";

test("a Persian line gets the right-to-left marker", () => {
  assert.equal(rtl("تکلیف جدید"), `${RLM}تکلیف جدید`);
  assert.equal(rtl("<b>تکلیف جدید</b>"), `${RLM}<b>تکلیف جدید</b>`);
  assert.equal(rtl("۱. صفحهٔ ۳"), `${RLM}۱. صفحهٔ ۳`);
  assert.equal(rtl("📚 <b>تکلیف</b>"), `${RLM}📚 <b>تکلیف</b>`);
});

test("an English line stays left-to-right", () => {
  assert.equal(rtl("Language set to English."), "Language set to English.");
  assert.equal(rtl("Added “word”."), "Added “word”.");
  assert.equal(rtl("<b>Today</b>"), "<b>Today</b>");
});

test("the direction follows the first strong character, not the html tags", () => {
  assert.equal(isRtlLine("<b>تکلیف</b>"), true);
  assert.equal(isRtlLine("<b>Today</b>"), false);
  assert.equal(isRtlLine("Added «واژه»."), false);
  assert.equal(isRtlLine("۱. <b>تکلیف</b>"), true);
  assert.equal(isRtlLine("2. <b>Assignment</b>"), false);
});

test("the block keeps every line separate", () => {
  assert.equal(rtlBlock(["تکلیف", "Assignment"]), `${RLM}تکلیف\nAssignment`);
});

test("user text is escaped for html", () => {
  const raw = "<b>x</b> & y";
  const escaped = esc(raw);
  assert.ok(!escaped.includes("<b>"), "the tag was not escaped");
  assert.ok(!escaped.includes("& y"), "the ampersand was not escaped");
  assert.ok(escaped.includes("&"), "the escaped entities are missing");
  assert.equal(esc(null), "");
});

test("captions are shortened with an ellipsis", () => {
  assert.equal(truncateCaption("abcdef", 4), "abc…");
  assert.equal(truncateCaption("abc", 10), "abc");
});
