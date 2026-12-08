
import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = { Telegram: { WebApp: { initData: "" } } };
globalThis.document = { documentElement: { dataset: {}, lang: "", dir: "" } };
globalThis.localStorage = {
  store: new Map(),
  getItem(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  },
  setItem(key, value) {
    this.store.set(key, value);
  },
};

const { api, setServerlessTimeout } = await import("../webapp/static/js/api.js");
const { t } = await import("../webapp/static/js/i18n/index.js");
const { applyLocale, applyTheme, resolveLocale, resolveTheme, savePreference, state } =
  await import("../webapp/static/js/store.js");

function installServerless(handler) {
  globalThis.window.Telegram.WebApp.Serverless = {
    call(name, input, callback) {
      return handler(name, input, callback);
    },
  };
}

function removeServerless() {
  delete globalThis.window.Telegram.WebApp.Serverless;
}

test("switching the locale changes the translations right away", () => {
  applyLocale("fa");
  assert.equal(t("nav.today"), "امروز");

  applyLocale("en");
  assert.equal(t("nav.today"), "Today");
  assert.equal(globalThis.document.documentElement.lang, "en");
  assert.equal(globalThis.document.documentElement.dir, "ltr");

  applyLocale("fa");
  assert.equal(t("nav.today"), "امروز");
});

test("the user's locale wins over the stored one", () => {
  applyLocale("fa");
  assert.equal(resolveLocale({ locale: "en" }), "en");
  assert.equal(resolveLocale({}), state.locale);
});

test("a guessed theme is not stored as the user's choice", () => {
  globalThis.localStorage.store.delete("ht.theme");

  applyTheme("dark", false);

  assert.equal(state.theme, "dark");
  assert.equal(globalThis.localStorage.getItem("ht.theme"), null);

  applyTheme("light");
  assert.equal(globalThis.localStorage.getItem("ht.theme"), "light");
  assert.equal(resolveTheme({}), "light");
});

test("the locale is applied even when the server rejects the change", async () => {
  installServerless((name, input, callback) => callback({ type: "INTERNAL", message: "boom" }));

  await savePreference({ locale: "en" });

  assert.equal(state.locale, "en");
  assert.equal(t("nav.today"), "Today");
  removeServerless();
});

test("a bridge that never answers does not block the interface forever", async () => {
  installServerless(() => undefined);
  setServerlessTimeout(50);

  const started = Date.now();
  // A missing bridge response is a timeout instead of a server error
  await assert.rejects(api.me(), (error) => error.code === "timeout");
  assert.ok(Date.now() - started < 5000, "the request did not time out");
  setServerlessTimeout(20000);
  removeServerless();
});

test("a bridge that returns a promise is supported", async () => {
  installServerless((name, input, callback) => {
    callback(null, { user: { id: 7 } });
    return Promise.resolve({ user: { id: 7 } });
  });

  const data = await api.me();

  assert.deepEqual(data, { user: { id: 7 } });
  removeServerless();
});
