import test from "node:test";
import assert from "node:assert/strict";

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const sourceRoots = [
  join(root, "tgcloud"),
  join(root, "webapp"),
];
const sourceExtensions = new Set([".js", ".mjs", ".css", ".html", ".json"]);
const forbiddenPatterns = [
  /dl_(?:sub|asg)_/i,
  /startapp=dl_/i,
  /file_links/i,
  /download_until/i,
  /download_(?:link|url)/i,
  /prepareExam/,
  /renderDownloadPage/,
  /parseDownloadStartParam/,
  /downloadUploadChunk/,
  /downloadTelegramFile/,
  /data_base64/,
  /createObjectURL/,
  /api\.file\(/,
  /fileViewer/,
  /file-view/,
];

function sourceFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...sourceFiles(path));
    } else if (sourceExtensions.has(extname(entry.name))) {
      files.push(path);
    }
  }
  return files;
}

test("the generated file-link and in-app preview flow stays removed", () => {
  assert.equal(existsSync(join(root, "tgcloud", "endpoints", "file.js")), false);
  assert.equal(existsSync(join(root, "app")), false);

  for (const directory of sourceRoots) {
    for (const file of sourceFiles(directory)) {
      const source = readFileSync(file, "utf8");
      for (const pattern of forbiddenPatterns) {
        assert.doesNotMatch(
          source,
          pattern,
          `${file.slice(root.length + 1)} still contains removed preview code`,
        );
      }
    }
  }
});
