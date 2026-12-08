
import { fetch } from "sdk";

import { loadSettings } from "../config.js";
import { base64Encode } from "./base64.js";
import { AIProvider } from "./mock.js";

export const SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    summary_fa: { type: "string" },
    topic: { type: "string" },
  },
  required: ["summary_fa", "topic"],
};

const QUESTION_SCHEMA = {
  type: "object",
  properties: {
    question: { type: "string" },
    options: { type: "array", items: { type: "string" }, minItems: 4, maxItems: 4 },
    correct_index: { type: "integer" },
    explanation_fa: { type: "string" },
  },
  required: ["question", "options", "correct_index", "explanation_fa"],
};

export const EXAM_SCHEMA = {
  type: "object",
  properties: { questions: { type: "array", items: QUESTION_SCHEMA } },
  required: ["questions"],
};

export class GeminiProvider extends AIProvider {
  constructor(apiKey = null, model = null) {
    super();
    this.apiKey = apiKey;
    this.model = model;
  }

  async resolveSettings() {
    const settings = await loadSettings();
    return {
      apiKey: this.apiKey || settings.gemini_api_key || "",
      model: this.model || settings.gemini_model || "",
      timeoutSeconds: Number(settings.ai_timeout_seconds ?? 30),
    };
  }

  generationConfig(schema, model) {
    // Plain structured responses avoid thinking features that exceed serverless limits
    return {
      response_mime_type: "application/json",
      response_schema: schema,
      temperature: 0.3,
      maxOutputTokens: GeminiProvider.MAX_OUTPUT_TOKENS,
    };
  }

  async generateStructured(prompt, schema, imageBytes = null, mimeType = null, fileReference = null) {
    const { apiKey, model, timeoutSeconds } = await this.resolveSettings();
    const url = `${GeminiProvider.BASE_URL}/models/${model}:generateContent`;

    const parts = [{ text: prompt }];
    // Unsupported file types are omitted so the remaining text flow can continue
    const externalFile = fileReference?.uri ? fileReference : null;
    const effectiveMimeType = String(externalFile?.mimeType ?? mimeType ?? "").trim().toLowerCase();
    const hasFile = Boolean(externalFile || (imageBytes && imageBytes.length));
    const supported = hasFile && isSupportedMimeType(effectiveMimeType);
    if (hasFile && !supported) {
      console.warn("gemini: unsupported file type, sending the prompt without the file", effectiveMimeType);
    }

    // Large files use the Files API to avoid inflating requests with Base64
    let uploadedFile = null;
    if (supported) {
      if (externalFile) {
        parts.push({
          file_data: {
            mime_type: effectiveMimeType,
            file_uri: externalFile.uri,
          },
        });
      } else if (imageBytes.length > GeminiProvider.INLINE_FILE_LIMIT_BYTES) {
        uploadedFile = await this.uploadFile(imageBytes, effectiveMimeType, apiKey);
        parts.push({
          file_data: {
            mime_type: effectiveMimeType,
            file_uri: uploadedFile.uri,
          },
        });
      } else {
        parts.push({
          inline_data: {
            mime_type: effectiveMimeType,
            data: base64Encode(imageBytes),
          },
        });
      }
    }

    const body = {
      contents: [{ parts }],
      generationConfig: this.generationConfig(schema, model),
    };

    // Timeout controls are optional because serverless does not provide them
    const canAbort =
      typeof AbortController === "function" && typeof setTimeout === "function";
    const controller = canAbort ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), Math.max(1, timeoutSeconds) * 1000)
      : null;

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(body),
        ...(controller ? { signal: controller.signal } : {}),
      });

      const status = Number(response?.status ?? 0);
      if (response?.ok === false || status >= 400) {
        const detail = await errorDetail(response);
        const error = new Error(
          `gemini request failed with status ${status}${detail ? `: ${detail}` : ""}`,
        );
        error.status = status;
        error.geminiMessage = detail;
        throw error;
      }

      const data = await response.json();
      const candidate = data?.candidates?.[0];
      const finishReason = candidate?.finishReason ?? null;
      const responseParts = candidate?.content?.parts ?? [];
      const text = responseParts.map((part) => part?.text ?? "").join("");

      if (!text) {
        const error = new Error(`empty AI response (finishReason=${finishReason})`);
        error.status = status;
        error.geminiMessage = `empty AI response (finishReason=${finishReason})`;
        throw error;
      }

      try {
        return JSON.parse(text);
      } catch (error) {
        const failure = new Error(
          `AI response is not valid JSON (finishReason=${finishReason}, len=${text.length})`,
        );
        failure.status = status;
        throw failure;
      }
    } finally {
      if (timer) clearTimeout(timer);
      if (uploadedFile) await this.deleteFile(uploadedFile, apiKey);
    }
  }

  async uploadFileForModel(fileBytes, mimeType) {
    const { apiKey } = await this.resolveSettings();
    const uploaded = await this.uploadFile(fileBytes, mimeType, apiKey);
    return {
      uri: uploaded.uri,
      name: uploaded.name,
      mimeType,
    };
  }

  // Resumable upload state is persisted so later calls can send small chunks
  async startFileUpload(fileSize, mimeType) {
    const { apiKey } = await this.resolveSettings();
    const response = await fetch(GeminiProvider.FILES_UPLOAD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(fileSize),
        "X-Goog-Upload-Header-Content-Type": mimeType,
      },
      body: JSON.stringify({ file: { display_name: "homework" } }),
    });
    const body = await response.text();
    const uploadUrl = response.headers.get("x-goog-upload-url");
    if (!response.ok || !uploadUrl) {
      const error = new Error(
        `gemini file upload could not start with status ${response.status}: ${body.slice(0, 300)}`,
      );
      error.status = Number(response.status ?? 0) || 500;
      throw error;
    }
    return { uploadUrl, offset: 0 };
  }

  async uploadFileChunk(uploadUrl, fileBytes, offset, final = false) {
    if (!uploadUrl) {
      const error = new Error("gemini resumable upload has no upload URL");
      error.status = 500;
      throw error;
    }
    const response = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(fileBytes.length),
        "X-Goog-Upload-Offset": String(offset),
        "X-Goog-Upload-Command": final ? "upload, finalize" : "upload",
      },
      body: fileBytes,
    });
    const body = await response.text();
    const acceptedOffset = Number(
      response.headers.get("x-goog-upload-size-received") ?? offset + fileBytes.length,
    );
    if (!response.ok && response.status !== 308) {
      const error = new Error(
        `gemini file upload failed with status ${response.status}: ${body.slice(0, 300)}`,
      );
      error.status = Number(response.status ?? 0) || 500;
      throw error;
    }
    if (!final) {
      return { offset: acceptedOffset, uri: null, name: null };
    }

    const data = parseUploadResponse(body);
    const uri = data?.file?.uri ?? null;
    const name = data?.file?.name ?? null;
    if (!uri || !name) {
      const failure = new Error("gemini file upload did not return a file URI");
      failure.status = 502;
      throw failure;
    }
    return { offset: acceptedOffset, uri, name };
  }

  // The remote offset is reconciled after a lost upload response
  async queryFileUpload(uploadUrl) {
    if (!uploadUrl) return null;
    const response = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Length": "0",
        "X-Goog-Upload-Command": "query",
      },
    });
    const body = await response.text();
    if (!response.ok && response.status !== 308) {
      const error = new Error(
        `gemini upload status failed with status ${response.status}: ${body.slice(0, 300)}`,
      );
      error.status = Number(response.status ?? 0) || 500;
      throw error;
    }
    const rawOffset = response.headers.get("x-goog-upload-size-received");
    const offset = Number(rawOffset);
    const data = parseUploadResponse(body);
    return {
      offset: Number.isSafeInteger(offset) && offset >= 0 ? offset : null,
      uri: data?.file?.uri ?? null,
      name: data?.file?.name ?? null,
    };
  }

  // File readiness is checked separately so slow processing does not consume the invocation
  async ensureFileReady(fileReference) {
    if (!fileReference?.name) return true;
    const { apiKey } = await this.resolveSettings();
    const response = await fetch(`${GeminiProvider.BASE_URL}/${fileReference.name}`, {
      method: "GET",
      headers: { "x-goog-api-key": apiKey },
    });
    const body = await response.text();
    if (!response.ok) {
      const error = new Error(
        `gemini file state request failed with status ${response.status}: ${body.slice(0, 300)}`,
      );
      error.status = Number(response.status ?? 0) || 500;
      throw error;
    }
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      const error = new Error("gemini returned an invalid file state response");
      error.status = 502;
      throw error;
    }
    const state = String(data?.state ?? data?.file?.state ?? "").toUpperCase();
    if (state === "ACTIVE") return true;
    if (!state) {
      const error = new Error("gemini returned no state for the homework file");
      error.status = 502;
      throw error;
    }
    if (state === "FAILED") {
      const error = new Error("gemini could not process the uploaded homework file");
      error.status = 422;
      throw error;
    }
    const error = new Error(`gemini homework file is not ready (state=${state})`);
    error.status = 503;
    throw error;
  }

  async deleteModelFile(fileReference) {
    if (!fileReference?.name) return true;
    const { apiKey } = await this.resolveSettings();
    return await this.deleteFile(fileReference, apiKey);
  }

  // Original bytes are streamed without Base64 expansion
  async uploadFile(fileBytes, mimeType, apiKey) {
    const session = await this.startFileUpload(fileBytes.length, mimeType);
    const uploaded = await this.uploadFileChunk(
      session.uploadUrl,
      fileBytes,
      session.offset,
      true,
    );
    return { uri: uploaded.uri, name: uploaded.name };
  }

  async deleteFile(file, apiKey) {
    try {
      const response = await fetch(`${GeminiProvider.BASE_URL}/${file.name}`, {
        method: "DELETE",
        headers: { "x-goog-api-key": apiKey },
      });
      await response.text();
    } catch (error) {
      // Gemini removes temporary files automatically after 48 hours
      console.warn("gemini: could not delete the temporary file", error);
    }
  }
}

// Unknown binary types are rejected because the model cannot infer their content
const DOCUMENT_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.presentation",
  "application/vnd.oasis.opendocument.spreadsheet",
]);

const FILENAME_MIME_TYPES = new Map([
  [".doc", "application/msword"],
  [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  [".dotx", "application/vnd.openxmlformats-officedocument.wordprocessingml.template"],
  [".odp", "application/vnd.oasis.opendocument.presentation"],
  [".ods", "application/vnd.oasis.opendocument.spreadsheet"],
  [".odt", "application/vnd.oasis.opendocument.text"],
  [".pdf", "application/pdf"],
  [".ppt", "application/vnd.ms-powerpoint"],
  [".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  [".xls", "application/vnd.ms-excel"],
  [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
]);

export function isSupportedMimeType(mimeType) {
  const value = String(mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (!value) return false;
  if (DOCUMENT_MIME_TYPES.has(value)) return true;
  return /^(image|text|video|audio)\//.test(value);
}

// Supported filename extensions provide a safe fallback when browser MIME data is missing
export function mimeTypeForFilename(filename) {
  const name = String(filename ?? "").trim().toLowerCase();
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  return FILENAME_MIME_TYPES.get(name.slice(dot)) ?? null;
}

async function errorDetail(response) {
  try {
    const text = await response.text();
    if (!text) return "";
    const data = JSON.parse(text);
    return String(data?.error?.message ?? "").slice(0, 300);
  } catch {
    return "";
  }
}

function parseUploadResponse(body) {
  if (!body) return null;
  try {
    return JSON.parse(String(body));
  } catch {
    return null;
  }
}

GeminiProvider.BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
GeminiProvider.FILES_UPLOAD_URL = "https://generativelanguage.googleapis.com/upload/v1beta/files";
GeminiProvider.INLINE_FILE_LIMIT_BYTES = 700 * 1024;
GeminiProvider.MAX_OUTPUT_TOKENS = 4096;
