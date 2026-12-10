/**
 * The registry v1 pattern catalog: planned entries from the roadmap, replaced by written
 * patterns. The registry build and the server both use it, so CLI versions that only read
 * `patterns` get the same data from either.
 */

import type { Release } from "./release.ts";
import type { Taxonomy } from "./taxonomy.ts";

const STATUS_SYMBOLS: Readonly<Record<string, string>> = {
  "✅": "published",
  "🟡": "in-progress",
  "⬜": "planned",
};

/**
 * Names whose canonical slug differs from plain slugification. These are the ids
 * pattern cross-references use; keep in sync with the `pattern.yaml` files.
 */
const SLUG_OVERRIDES: Readonly<Record<string, string>> = {
  "Faithfulness / Groundedness Evaluation": "faithfulness-groundedness",
  "Tracing / Spans": "tracing",
};

/** Files embedded verbatim into published entries so `map add` works offline. */
const EMBEDDED_FILES = ["prompt.md", "acceptance.md"] as const;

export interface RegistryEntry {
  id: string;
  name: string;
  category: string;
  status: string;
  summary?: string;
  maturity?: string;
  alsoKnownAs?: string[];
  score?: unknown;
  whenToUse?: string[];
  whenNotToUse?: string[];
  related?: string[];
  references?: string[];
  files?: Record<string, string>;
}

function parseRoadmap(markdown: string, taxonomy: Taxonomy): RegistryEntry[] {
  const entries: RegistryEntry[] = [];
  let category: string | undefined;

  for (const line of markdown.split("\n")) {
    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) {
      // Section headings are the taxonomy names of pattern categories.
      category = taxonomy.categories.find((entry) => entry.patternCategory !== undefined && entry.name === heading[1])?.patternCategory;
      continue;
    }
    if (category === undefined) continue;

    const item = line.match(/^-\s+(\S+)\s+(.+?)\s*$/);
    if (!item) continue;
    const status = STATUS_SYMBOLS[item[1]!];
    if (status === undefined) continue;

    const name = stripMarkdownLink(item[2]!);
    entries.push({ id: `${category}/${slugify(name)}`, name, category, status });
  }
  return entries;
}

/** `[Chunking](patterns/retrieval/chunking/)` → `Chunking`. */
function stripMarkdownLink(text: string): string {
  const link = text.match(/^\[(.+?)\]\(.+?\)$/);
  return link ? link[1]! : text;
}

function slugify(name: string): string {
  const override = SLUG_OVERRIDES[name];
  if (override !== undefined) return override;
  return name
    .replace(/\(.*?\)/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** A written pattern in the registry v1 shape. */
function patternEntry(release: Release): RegistryEntry {
  const { manifest, files } = release;
  const related = manifest.related.filter((ref) => ref.startsWith("pattern/"));
  const spec = manifest.spec as { maturity?: string; score?: unknown; whenToUse?: string[]; whenNotToUse?: string[]; references?: string[] };
  const embedded = Object.fromEntries(files.filter((file) => (EMBEDDED_FILES as readonly string[]).includes(file.path)).map((file) => [file.path, file.content]));
  return {
    id: manifest.id,
    name: manifest.name,
    category: manifest.id.split("/")[0]!,
    status: "published",
    summary: manifest.description,
    ...(spec.maturity !== undefined && { maturity: spec.maturity }),
    ...(manifest.aliases.length > 0 && { alsoKnownAs: [...manifest.aliases] }),
    ...(spec.score !== undefined && { score: spec.score }),
    ...(spec.whenToUse !== undefined && { whenToUse: spec.whenToUse }),
    ...(spec.whenNotToUse !== undefined && { whenNotToUse: spec.whenNotToUse }),
    ...(related.length > 0 && { related: related.map((ref) => ref.slice("pattern/".length)) }),
    ...(spec.references !== undefined && { references: spec.references }),
    ...(Object.keys(embedded).length > 0 && { files: embedded }),
  };
}

/** Catalog entries sorted by category and name. */
export function patternCatalog(roadmap: string, taxonomy: Taxonomy, releases: readonly Release[]): RegistryEntry[] {
  const byId = new Map(parseRoadmap(roadmap, taxonomy).map((entry) => [entry.id, entry]));
  for (const release of releases.filter((entry) => entry.manifest.type === "pattern")) {
    const entry = patternEntry(release);
    byId.set(entry.id, entry);
  }
  return [...byId.values()].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}
