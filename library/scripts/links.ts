#!/usr/bin/env node
/**
 * Pins the skills in `.map/links` to their authors' current versions (ADR-0015), and writes
 * `.map/links.lock.json`. A person reviews the result before it is merged.
 *
 * Usage:
 *   GITHUB_TOKEN=... node library/scripts/links.ts [--check | --new | --rescan]
 *
 *   --check   resolve and scan links that are not pinned yet, and write nothing
 *   --new     pin only links that are not pinned yet
 *   --rescan  run the checks again for skills that did not change
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { LinksLock } from "../../packages/core/src/index.ts";
import { LINKS_LOCK, lockLinks, parseTaxonomy, readLinked, readLinks, readLinksLock, serializeLinksLock } from "../../packages/core/src/index.ts";

const MAP_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../.map");
const has = (flag: string) => process.argv.includes(flag);

const taxonomy = parseTaxonomy(await readFile(join(MAP_DIR, "taxonomy.yaml"), "utf8"));
const links = await readLinks(MAP_DIR, taxonomy);
const previous = await readLinksLock(MAP_DIR);
const { pending } = await readLinked(MAP_DIR, taxonomy);
const key = (link: { repository: string; path: string }) => `${link.repository.toLowerCase()}#${link.path}`;
const wanted = has("--check") || has("--new") ? pending : links;
const token = process.env["GITHUB_TOKEN"];

const { lock, outcomes } = await lockLinks(wanted, previous, { fetch, taxonomy, rescan: has("--rescan"), ...(token !== undefined && token !== "" ? { token } : {}) });
for (const { request, status, entry, message } of outcomes) {
  const version = entry?.versions[0];
  console.log(`${status}: ${entry?.ref ?? `${request.repository} ${request.path}`}${version !== undefined ? ` ${version.version}, license ${version.license ?? "not stated"}${version.installable ? "" : " (listed only)"}` : ""}${message !== undefined ? `: ${message}` : ""}`);
  if (status === "added" || status === "updated") for (const finding of version!.findings) console.log(`  inspect: ${finding.file}${finding.line !== undefined ? `:${finding.line}` : ""} ${finding.message}`);
}

if (!has("--check")) {
  const resolved = new Set(wanted.map(key));
  const listed = new Set(links.map(key));
  // Links that were not looked at now stay pinned. Links that were removed leave the registry.
  const rest = previous.links.filter((entry) => listed.has(key(entry)) && !resolved.has(key(entry)));
  const next: LinksLock = { lockfileVersion: 1, links: [...rest, ...lock.links] };
  await writeFile(join(MAP_DIR, LINKS_LOCK), serializeLinksLock(next));
}
const count = (status: string) => outcomes.filter((outcome) => outcome.status === status).length;
console.log(`${count("added")} added, ${count("updated")} updated, ${count("unchanged")} unchanged, ${count("failed")} failed.`);
if (count("failed") > 0) process.exitCode = 1;
