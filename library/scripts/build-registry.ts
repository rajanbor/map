#!/usr/bin/env node
/**
 * Builds `registry.json`, the artifact every MAP tool reads.
 *
 *  - `patterns`: the registry v1 catalog. `ROADMAP.md` provides planned entries, and
 *    written patterns in `.map/patterns` replace them.
 *  - `releases`, `taxonomy`, `verifications`, `revocations`: every versioned resource in
 *    the publisher workspace (`.map/`), embedded so that clients can install offline.
 *
 * The contract is documented in library/docs/specs/registry.md.
 *
 * Usage:
 *   node library/scripts/build-registry.ts [--out <path>] [--check] [--previous <registry.json>]
 *
 * `--check` validates and writes nothing. `--previous` keeps versions from an earlier
 * registry and fails if published content changed without a version bump.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { IndexedRelease } from "../../packages/core/src/index.ts";
import { categoryForPattern, mergeReleases, parseRegistryIndex, patternCatalog, readCurated, withoutChecks } from "../../packages/core/src/index.ts";

const LIBRARY = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAP_DIR = join(LIBRARY, "../.map");
const REPOSITORY_URL = "https://github.com/rajanbor/map";

async function build(previousPath: string | undefined) {
  const { taxonomy, releases: current, linked, pending } = await readCurated(MAP_DIR);
  const errors: string[] = [];
  const patterns = patternCatalog(await readFile(join(LIBRARY, "ROADMAP.md"), "utf8"), taxonomy, current);
  const byId = new Map(patterns.map((entry) => [entry.id, entry]));
  if (!patterns.some((entry) => entry.status === "planned")) errors.push("ROADMAP.md yielded no planned entries");
  for (const release of current.filter((entry) => entry.manifest.type === "pattern")) {
    const category = release.manifest.id.split("/")[0]!;
    if (categoryForPattern(taxonomy, category) === undefined) errors.push(`${release.ref}: '${category}' is not a pattern category in taxonomy.yaml`);
  }
  // Every related id must resolve, to a resource or to a planned pattern.
  for (const release of current) {
    for (const ref of release.manifest.related) {
      const known = current.some((other) => other.ref === ref) || (ref.startsWith("pattern/") && byId.has(ref.slice("pattern/".length)));
      if (!known) errors.push(`${release.ref}: related resource '${ref}' not found`);
    }
  }

  const previous = previousPath !== undefined ? parseRegistryIndex(JSON.parse(await readFile(previousPath, "utf8"))) : undefined;
  // Static registries embed files or link to them. Other entries came from a server and cannot be kept.
  const kept = (previous?.releases ?? []).filter((entry: IndexedRelease) => entry.files !== undefined || entry.link !== undefined);
  const releases = mergeReleases(kept, [...current, ...linked.map(withoutChecks)]);
  const registry = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: { repository: REPOSITORY_URL, version: (await readFile(join(LIBRARY, "VERSION"), "utf8")).trim() },
    categories: taxonomy.categories.flatMap((category) => category.patternCategory ?? []),
    patterns,
    taxonomy,
    releases,
    verifications: previous?.verifications ?? [],
    revocations: previous?.revocations ?? [],
  };
  return { registry, errors, summary: `${patterns.length} patterns, ${releases.length} resource releases${pending.length > 0 ? `, ${pending.length} links that are not pinned yet (run 'pnpm links')` : ""}` };
}

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const outPath = option("--out") ?? join(LIBRARY, "dist", "registry.json");

try {
  const { registry, errors, summary } = await build(option("--previous"));
  if (errors.length > 0) throw new Error(errors.join("\n"));
  if (args.includes("--check")) process.stdout.write(`registry OK: ${summary}.\n`);
  else {
    if (!existsSync(dirname(outPath))) await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, `${JSON.stringify(registry, null, 2)}\n`);
    process.stdout.write(`wrote ${outPath}: ${summary}.\n`);
  }
} catch (error) {
  for (const line of (error instanceof Error ? error.message : String(error)).split("\n")) process.stderr.write(`error: ${line}\n`);
  process.exit(1);
}
