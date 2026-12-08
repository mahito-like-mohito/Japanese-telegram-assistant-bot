// Submission bytes stay on Telegram and are downloaded only when AI work needs them
// The real file type comes from its bytes because Telegram metadata can be generic

import { api } from "sdk";

import { isSupportedMimeType, mimeTypeForFilename } from "../ai/gemini.js";
import { getSubmissionUpload } from "../repo/submissions.js";

const PDF_MAGIC = "%PDF-";

// Unsupported types return no model safe type to avoid a rejected Gemini request
export function detectMimeType(bytes, fileType = null) {
  const input = toBytes(bytes);
  if (input.length === 0) return null;

  if (startsWith(input, PDF_MAGIC)) return "application/pdf";
  if (input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) return "image/jpeg";
  if (startsWith(input, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (startsWith(input, "GIF87a") || startsWith(input, "GIF89a")) return "image/gif";
  if (startsWith(input, "RIFF") && startsWith(input, "WEBP", 8)) return "image/webp";
  if (startsWith(input, "BM")) return "image/bmp";

  // Office and OpenDocument subtypes require declared metadata because their container signatures are shared
  if (startsWith(input, "PK\x03\x04")) return null;
  if (
    input[0] === 0xd0 &&
    input[1] === 0xcf &&
    input[2] === 0x11 &&
    input[3] === 0xe0
  ) {
    return null;
  }

  if (looksLikeText(input)) return "text/plain";

  if (fileType === "photo") return "image/jpeg";
  return null;
}

export function resolveSubmissionMimeType(bytes, contentType = null, filename = null) {
  const sniffed = detectMimeType(bytes);
  if (sniffed) return sniffed;
  const declared = String(contentType ?? "").split(";")[0].trim().toLowerCase();
  if (isSupportedMimeType(declared)) return declared;
  return mimeTypeForFilename(filename);
}

// Truncated PDF files are rejected before Gemini receives them
export function isCompletePdf(bytes) {
  const input = toBytes(bytes);
  if (!startsWith(input, PDF_MAGIC)) return true;
  const tail = input.slice(Math.max(0, input.length - 4096));
  return containsAscii(tail, "%%EOF");
}

export async function loadSubmissionFile(submission) {
  const fileId = submission?.file_id;
  if (!fileId) return { bytes: null, mimeType: null };

  try {
    let bytes = null;
    let declaredType = null;
    let filename = null;
    if (typeof api.getFileStream === "function") {
      try {
        const stream = await api.getFileStream(fileId);
        bytes = await stream?.bytes?.();
        declaredType = stream?.file?.mime_type ?? null;
        filename = stream?.file?.file_name ?? null;
      } catch {
        // Older runtimes only expose direct file content
        bytes = null;
      }
    }
    if (!bytes) {
      bytes = await api.getFileContent(fileId);
    }
    if (!bytes || typeof bytes.length !== "number" || bytes.length === 0) {
      return { bytes: null, mimeType: null };
    }
    const mimeType = resolveSubmissionMimeType(
      bytes,
      declaredType ?? submission?.file_type,
      filename,
    );
    if (!mimeType) {
      console.warn("unsupported submission file type", submission?.id, submission?.file_type);
      return { bytes: null, mimeType: null };
    }
    if (mimeType === "application/pdf" && !isCompletePdf(bytes)) {
      console.warn("the submission pdf is incomplete", submission?.id);
      return { bytes: null, mimeType: null };
    }
    return { bytes, mimeType };
  } catch (error) {
    console.error("could not download the submission file", submission?.id, error);
    return { bytes: null, mimeType: null };
  }
}

function toBytes(bytes) {
  if (!bytes) return new Uint8Array();
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return new Uint8Array(bytes);
}

function startsWith(bytes, text, offset = 0) {
  if (bytes.length < offset + text.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

function containsAscii(bytes, text) {
  outer: for (let index = 0; index <= bytes.length - text.length; index += 1) {
    for (let cursor = 0; cursor < text.length; cursor += 1) {
      if (bytes[index + cursor] !== text.charCodeAt(cursor)) continue outer;
    }
    return true;
  }
  return false;
}

function looksLikeText(bytes) {
  const sample = bytes.slice(0, 1024);
  if (sample.length === 0) return false;
  let printable = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte === 9 || byte === 10 || byte === 13 || byte >= 32) printable += 1;
  }
  return printable / sample.length > 0.9;
}

// Staged Gemini files are reused before downloading the original Telegram file
export async function resolveSubmissionFile(submission, provider = null) {
  const uploadId = String(submission?.source_upload_id ?? "").trim();
  const upload = uploadId ? await getSubmissionUpload(uploadId) : null;
  const version = Number(submission?.content_version ?? 1);
  const isCurrentUpload =
    upload &&
    String(upload.upload_id ?? "") === uploadId &&
    Number(upload.submission_id) === Number(submission?.id) &&
    (upload.submission_version === null ||
      upload.submission_version === undefined ||
      Number(upload.submission_version) === version);

  if (isCurrentUpload && upload.ai_file_uri && upload.ai_file_name) {
    const mimeType = resolveSubmissionMimeType(
      null,
      upload.mime_type,
      upload.filename,
    );
    if (mimeType) {
      const fileReference = {
        uri: String(upload.ai_file_uri),
        name: String(upload.ai_file_name),
        mimeType,
      };
      try {
        await provider?.ensureFileReady?.(fileReference);
        return { bytes: null, mimeType, fileReference, upload };
      } catch (error) {
        // Existing submissions can recreate deleted model files from retained chunks
        console.warn("the staged submission file is not ready", submission?.id, error);
      }
    }
  }

  const direct = await loadSubmissionFile(submission);
  return { ...direct, fileReference: null, upload: null };
}
