
export { db } from "./db.js";
export {
  api,
  BotApiError,
  resetApiMock,
  apiCallsFor,
  setApiResponse,
  throwApiError,
} from "./api.js";
export { fetch, resetFetchMock, setFetchHandler } from "./fetch.js";

export class InputFile {
  constructor(bytes, filename = "file.bin", options = {}) {
    this.bytes = bytes;
    this.filename = filename;
    this.type = options.type ?? null;
  }
}

export class EndpointError extends Error {
  constructor(description, parameters = null) {
    super(description);
    this.name = "EndpointError";
    this.type = "ENDPOINT_ERROR";
    this.description = description;
    this.parameters = parameters;
  }
}
