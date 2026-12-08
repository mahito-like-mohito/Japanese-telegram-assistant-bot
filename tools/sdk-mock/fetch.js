
const calls = [];
const handlers = new Map();

export function resetFetchMock() {
  calls.length = 0;
  handlers.clear();
}

export function setFetchHandler(url, handler) {
  handlers.set(url, handler);
}

export const fetch = async (url, options = {}) => {
  calls.push({ url: String(url), options });
  const handler = handlers.get(String(url));
  if (!handler) {
    return {
      ok: false,
      status: 404,
      statusText: "Not Found",
      url: String(url),
      headers: { get: () => null, has: () => false, keys: () => [], entries: () => [] },
      async json() {
        return null;
      },
      async text() {
        return "";
      },
      body: null,
    };
  }
  const result = await handler(options);
  const headers = result?.__headers ?? {};
  const payload =
    result && typeof result === "object"
      ? Object.fromEntries(
          Object.entries(result).filter(([key]) => key !== "__status" && key !== "__headers"),
        )
      : result;
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const status = result?.__status ?? 200;
  const headerEntries = Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]);
  const responseHeaders = {
    get(name) {
      const wanted = String(name).toLowerCase();
      return headerEntries.find(([key]) => key === wanted)?.[1] ?? null;
    },
    has(name) {
      return responseHeaders.get(name) !== null;
    },
    keys() {
      return headerEntries.map(([key]) => key);
    },
    entries() {
      return headerEntries.map(([key, value]) => [key, value]);
    },
  };
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "OK",
    url: String(url),
    headers: responseHeaders,
    async json() {
      try {
        return JSON.parse(body);
      } catch {
        return null;
      }
    },
    async text() {
      return body;
    },
    body: null,
  };
};

fetch.body = {
  json: (value) => JSON.stringify(value),
  form: (value) => new URLSearchParams(value).toString(),
  text: (value) => String(value),
};
