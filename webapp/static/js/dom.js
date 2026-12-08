// Text content keeps user supplied names out of HTML markup

const SVG_NS = "http://www.w3.org/2000/svg";

// Nodes passed as attributes are treated as children to prevent silent child loss
export function el(spec, attrs = null, children = null) {
  const [tag, ...classes] = spec.split(".");
  const node = document.createElement(tag || "div");
  if (classes.length) node.className = classes.join(" ");

  if (Array.isArray(attrs) || isNode(attrs)) {
    children = attrs;
    attrs = null;
  }

  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "text") {
        node.textContent = String(value);
      } else if (key === "html") {
        throw new Error("raw html is not allowed");
      } else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2), value);
      } else if (key === "dataset") {
        Object.assign(node.dataset, value);
      } else if (value === true) {
        node.setAttribute(key, "");
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }

  append(node, children);
  return node;
}

function isNode(value) {
  if (!value || typeof value !== "object") return false;
  if (typeof Node !== "undefined" && value instanceof Node) return true;
  return typeof value.append === "function" && typeof value.tagName === "string";
}

export function append(parent, children) {
  if (children === null || children === undefined) return parent;
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

export function clear(node) {
  node.replaceChildren();
  return node;
}

export function icon(paths, viewBox = "0 0 24 24") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");
  for (const d of Array.isArray(paths) ? paths : [paths]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

export const ICONS = {
  today: "M4 7h16M4 12h10M4 17h7",
  create: "M12 5v14M5 12h14",
  groups: "M8 11a3 3 0 100-6 3 3 0 000 6zm8 0a3 3 0 100-6 3 3 0 000 6zM3 19c0-2.5 2.2-4 5-4s5 1.5 5 4m3-4c2.4.3 4 1.7 4 4",
  review: "M4 6h16M4 12h16M4 18h8M18 17l2 2 3-3",
  report: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  vocab: "M5 4h14v12H9l-4 4V4zm3 4h8M8 12h8M8 9h5",
  settings: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12c0-.5-.1-1-.2-1.4l1.7-1.3-2-3.4-2 .8a7 7 0 00-2.4-1.4L13.7 3h-3.4l-.4 2.3c-.9.3-1.7.8-2.4 1.4l-2-.8-2 3.4 1.7 1.3a7 7 0 000 2.8L3.5 14.7l2 3.4 2-.8c.7.6 1.5 1.1 2.4 1.4l.4 2.3h3.4l.4-2.3c.9-.3 1.7-.8 2.4-1.4l2 .8 2-3.4-1.7-1.3c.1-.4.2-.9.2-1.4z",
  file: "M14 3v5h5M6 3h9l5 5v13H6z",
  upload: "M12 16V5m-4 4l4-4 4 4M5 19h14",
  trash: "M4 7h16M9 7V5h6v2m-8 0l1 13h8l1-13",
  chevron: "M9 6l6 6-6 6",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  refresh: "M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5",
};

export function chevron(rtl) {
  const svg = icon(ICONS.chevron);
  if (rtl) svg.style.transform = "scaleX(-1)";
  return svg;
}
