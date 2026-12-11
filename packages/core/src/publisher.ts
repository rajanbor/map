/**
 * Turns a publisher workspace into releases. Used by the registry build and the server,
 * so both publish exactly the same curated content.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "./json-schema.ts";
import type { LinkRequest } from "./links.ts";
import { readLinked } from "./links.ts";
import type { IndexedRelease } from "./registry-index.ts";
import type { Attribution, Release } from "./release.ts";
import type { Author } from "./resource.ts";
import { createRelease } from "./release.ts";
import { satisfies } from "./semver.ts";
import type { Taxonomy } from "./taxonomy.ts";
import { parseTaxonomy, resolveCategory } from "./taxonomy.ts";
import { discoverResources } from "./workspace.ts";

export interface CuratedContent {
  readonly taxonomy: Taxonomy;
  readonly releases: readonly Release[];
  /** Skills that stay in their author's repository. They have no files. */
  readonly linked: readonly IndexedRelease[];
  /** Links that nobody pinned yet. They are not published. */
  readonly pending: readonly LinkRequest[];
}

const PROJECT = "Missing AI Patterns";

/** Contributors keep the credit for what they add. Review does not prove who they are. */
function attributionOf(author: Author | undefined): Attribution {
  if (author?.type === "anonymous") return { mode: "anonymous" };
  return author?.name === undefined || author.name === PROJECT ? { mode: "project", name: PROJECT } : { mode: "name", name: author.name };
}

/**
 * Throws when the workspace is not marked as a publisher, so that an ordinary project's
 * resources are never published by accident, and when any resource is not publishable.
 */
export async function readCurated(mapDir: string, executables?: ReadonlySet<string>): Promise<CuratedContent> {
  const config: unknown = JSON.parse(await readFile(join(mapDir, "map.config.json"), "utf8"));
  const registry = isRecord(config) ? config["registry"] : undefined;
  if (!isRecord(registry) || registry["role"] !== "publisher") {
    throw new Error(`${mapDir} is not a publisher workspace; set registry.role to "publisher" in map.config.json to publish its resources`);
  }
  const taxonomy = parseTaxonomy(await readFile(join(mapDir, "taxonomy.yaml"), "utf8"));
  const errors: string[] = [];
  const releases: Release[] = [];
  for (const { ref, resource, errors: problems } of await discoverResources(mapDir, executables)) {
    if (resource === undefined || problems.length > 0) {
      errors.push(...problems.map((problem) => `${ref}: ${problem}`));
      continue;
    }
    const { manifest } = resource;
    for (const category of manifest.categories) if (resolveCategory(taxonomy, category) === undefined) errors.push(`${ref}: unknown category '${category}'`);
    // Using the declared date keeps builds reproducible; they never read the clock.
    const date = manifest.updated ?? manifest.created;
    if (date === undefined) {
      errors.push(`${ref}: needs an 'updated' date, which becomes the release date`);
      continue;
    }
    try {
      releases.push(createRelease(resource, { publishedAt: `${date}T00:00:00.000Z`, origin: "curated", attribution: attributionOf(manifest.author) }));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  for (const release of releases) {
    for (const { ref, range } of release.manifest.dependencies) {
      if (!releases.some((other) => other.ref === ref && satisfies(other.version, range))) errors.push(`${release.ref}: dependency ${ref}@${range} is not in this workspace`);
    }
  }
  const { releases: linked, pending } = await readLinked(mapDir, taxonomy).catch((error: unknown) => {
    errors.push(error instanceof Error ? error.message : String(error));
    return { releases: [], pending: [] };
  });
  for (const { ref } of linked) if (releases.some((release) => release.ref === ref)) errors.push(`${ref} is both a local resource and a link`);
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return { taxonomy, releases, linked, pending };
}

/**
 * Add current releases to earlier ones. Published versions never change, so different
 * content under an existing version is an error.
 */
export function mergeReleases(previous: readonly IndexedRelease[], current: readonly IndexedRelease[]): IndexedRelease[] {
  const merged = new Map(previous.map((release) => [`${release.ref}@${release.version}`, release]));
  const changed: string[] = [];
  for (const release of current) {
    const key = `${release.ref}@${release.version}`;
    const existing = merged.get(key);
    if (existing === undefined) merged.set(key, release);
    else if (existing.integrity !== release.integrity) changed.push(key);
  }
  if (changed.length > 0) throw new Error(`content changed without a version bump: ${changed.join(", ")}`);
  return [...merged.values()].sort((a, b) => a.ref.localeCompare(b.ref) || a.version.localeCompare(b.version));
}
