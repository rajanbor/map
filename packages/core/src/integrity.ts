/**
 * Content integrity: SHA-256 over every file's relative path and content digest in sorted
 * order. File modes are excluded because MAP removes execute permission unless scripts
 * were approved.
 */

import { createHash } from "node:crypto";

export function contentIntegrity(files: ReadonlyArray<{ readonly path: string; readonly content: Buffer }>): string {
  return digestIntegrity(files.map((file) => ({ path: file.path, sha256: createHash("sha256").update(file.content).digest("hex") })));
}

/** The same digest from the SHA-256 of each file, for content that was not downloaded yet. */
export function digestIntegrity(files: ReadonlyArray<{ readonly path: string; readonly sha256: string }>): string {
  const hash = createHash("sha256");
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    hash.update(`${file.path}\0${file.sha256}\n`);
  }
  return `sha256-${hash.digest("hex")}`;
}

export const INTEGRITY = /^sha256-[0-9a-f]{64}$/;
