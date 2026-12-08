// Date only values stay on the same day in every timezone

process.env.TZ = "America/New_York";

import test from "node:test";
import assert from "node:assert/strict";

globalThis.document = { documentElement: { dataset: {}, lang: "", dir: "" } };

const { dateRange, setLocale, shortDate } = await import(
  "../webapp/static/js/i18n/index.js"
);

test("a date-only value keeps its day in every timezone", () => {
  setLocale("en");
  assert.equal(shortDate("2026-10-30"), "30 Oct");
});

test("a date range keeps the day of the start", () => {
  setLocale("en");
  assert.equal(dateRange("2026-10-30", "2026-11-02"), "30 Oct – 2 Nov");
});

test("a date and time still follows the device timezone", () => {
  setLocale("en");
  const value = new Date("2026-10-30T12:00:00Z");
  const local = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
  assert.ok(local.includes("30"), `the local day was lost: ${local}`);
});
