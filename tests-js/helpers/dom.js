
class StubText {
  constructor(text) {
    this.textContent = String(text);
    this.parentNode = null;
  }
}

export class StubNode {
  constructor(tag = "div") {
    this.tagName = String(tag).toUpperCase();
    this.className = "";
    this.value = "";
    this.style = {};
    this.dataset = {};
    this.attributes = {};
    this.children = [];
    this.parentNode = null;
    this.hidden = false;
    this.disabled = false;
    this.listeners = new Map();
    this._text = "";
  }

  get textContent() {
    const parts = [];
    if (this._text) parts.push(this._text);
    for (const child of this.children) parts.push(child.textContent ?? "");
    return parts.join("");
  }

  set textContent(value) {
    this._text = String(value);
    if (this.children) this.children = [];
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node === null || node === undefined || node === false) continue;
      const child = node instanceof StubNode ? node : new StubText(node);
      child.parentNode = this;
      this.children.push(child);
    }
  }

  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }

  remove() {
    const parent = this.parentNode;
    if (!parent) return;
    const index = parent.children.indexOf(this);
    if (index >= 0) parent.children.splice(index, 1);
    this.parentNode = null;
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(handler);
  }

  dispatch(type, event = {}) {
    for (const handler of this.listeners.get(type) ?? []) handler(event);
  }

  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }

  getAttribute(key) {
    return key in this.attributes ? this.attributes[key] : null;
  }

  removeAttribute(key) {
    delete this.attributes[key];
  }

  focus() {
    globalThis.document.activeElement = this;
  }

  querySelector(selector) {
    for (const child of this.children) {
      if (!child || typeof child.tagName !== "string") continue;
      if (matches(child, selector)) return child;
      const found = child.querySelector?.(selector);
      if (found) return found;
    }
    return null;
  }

  querySelectorAll(selector) {
    const found = [];
    for (const child of this.children) {
      if (!child || typeof child.tagName !== "string") continue;
      if (matches(child, selector)) found.push(child);
      found.push(...(child.querySelectorAll?.(selector) ?? []));
    }
    return found;
  }
}

function matches(node, selector) {
  if (selector.startsWith("#")) return node.attributes.id === selector.slice(1);
  const [tag, ...classes] = selector.split(".");
  if (tag && node.tagName !== tag.toUpperCase()) return false;
  return classes.every((name) => node.className.split(" ").includes(name));
}

export function findAll(node, tagName) {
  const found = [];
  const walk = (current) => {
    for (const child of current.children ?? []) {
      if (!child || typeof child.tagName !== "string") continue;
      if (child.tagName === tagName.toUpperCase()) found.push(child);
      walk(child);
    }
  };
  walk(node);
  return found;
}

export function installDom() {
  const body = new StubNode("body");
  const document = {
    documentElement: { dataset: {}, lang: "fa", dir: "rtl" },
    activeElement: null,
    body,
    createElement: (tag) => new StubNode(tag),
    createElementNS: (namespace, tag) => new StubNode(tag),
    createTextNode: (text) => new StubText(text),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelector: (selector) => body.querySelector(selector),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.document = document;
  globalThis.Node = StubNode;
  globalThis.window = { Telegram: { WebApp: { initData: "" } } };
  globalThis.localStorage = {
    store: new Map(),
    getItem(key) {
      return this.store.has(key) ? this.store.get(key) : null;
    },
    setItem(key, value) {
      this.store.set(key, value);
    },
  };
  return { document, body };
}

export function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}
