/**
 * Compares translated documentation with the English pages it was made from.
 *
 * Usage: node apps/registry/scripts/translations.ts [--update]
 * Without arguments it lists pages that are missing or older than the English text, and
 * changes nothing. After you revise a translation, `--update` marks all of them as current.
 */

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { digestOf } from "../src/translations.ts";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFile(join(root, file), "utf8");
const nav = JSON.parse(await read("docs/nav.json")) as { sections: { pages: { slug: string; file: string }[] }[] };
const path = "docs/pl/index.json";
const index = JSON.parse(await read(path)) as { pages: Record<string, { file?: string; source?: string }> };

let outdated = 0;
for (const page of nav.sections.flatMap((section) => section.pages)) {
  const entry = index.pages[page.slug];
  if (entry?.file === undefined) {
    console.log(`English only: ${page.file}`);
    continue;
  }
  const source = digestOf(await read(page.file));
  if (entry.source === source) continue;
  outdated += 1;
  console.log(`${process.argv.includes("--update") ? "marked as current" : "outdated"}: ${entry.file}`);
  entry.source = source;
}
if (process.argv.includes("--update")) await writeFile(join(root, path), `${JSON.stringify(index, null, 2)}\n`);
else if (outdated > 0) process.exitCode = 1;
