
// The build keeps the root page separate from the assets directory

import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(root, "webapp", "static");
const sourceIndex = join(source, "index.html");
const target = join(root, "dist");

await rm(target, { recursive: true, force: true });
await mkdir(join(target, "assets"), { recursive: true });

await cp(sourceIndex, join(target, "index.html"));
await cp(source, join(target, "assets"), {
  recursive: true,
  filter: (path) => resolve(path) !== resolve(sourceIndex),
});

console.log("static build ready: dist");
