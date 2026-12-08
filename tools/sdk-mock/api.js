
export class BotApiError extends Error {
  constructor(method, code, description, parameters = null) {
    super(`${method} failed with ${code}: ${description}`);
    this.name = "BotApiError";
    this.method = method;
    this.code = code;
    this.description = description;
    this.parameters = parameters;
  }
}

const calls = [];
const responses = new Map();

export function resetApiMock() {
  calls.length = 0;
  responses.clear();
}

export function apiCallsFor(method) {
  return calls.filter((call) => call.method === method);
}

export function setApiResponse(method, value) {
  responses.set(method, value);
}

export function throwApiError(method, code, description) {
  responses.set(method, new BotApiError(method, code, description));
}

export const api = new Proxy(
  {},
  {
    get(_target, property) {
      if (typeof property !== "string") return undefined;
      return async (params = {}) => {
        calls.push({ method: property, params });
        const canned = responses.get(property);
        if (canned instanceof Error) throw canned;
        if (canned !== undefined) {
          return typeof canned === "function" ? canned(params) : canned;
        }
        if (property === "getMe") return { id: 1, username: "mock_bot", is_bot: true };
        return true;
      };
    },
  },
);
