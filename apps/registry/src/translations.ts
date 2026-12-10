/**
 * Translated content, read from `docs/<locale>/` in the repository. `index.json` there
 * lists the pages, categories, and descriptions. Anything missing is shown in English.
 */

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SearchProvider, Taxonomy } from "@missing-ai-patterns/core";
import { createSearch } from "@missing-ai-patterns/core";
import type { Locale } from "./i18n.ts";
import type { CategoryCount } from "./pages/layout.ts";
import { groupCategories } from "./pages/layout.ts";
import type { Listing, Registry } from "./registry.ts";

export interface TranslationIndex {
  /** Section titles of the documentation, by English title. */
  readonly sections: Readonly<Record<string, string>>;
  /** Pages by slug. `source` is the digest of the English text that was translated. */
  readonly pages: Readonly<Record<string, { readonly title: string; readonly file?: string; readonly source?: string }>>;
  readonly categories: Readonly<Record<string, string>>;
  /** Descriptions by `<ref>@<version>`, so a new version never shows an old text. */
  readonly resources: Readonly<Record<string, string>>;
}

export const digestOf = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12);

export async function readTranslations(contentRoot: string, locale: Locale): Promise<TranslationIndex | undefined> {
  const text = await readFile(join(contentRoot, "docs", locale, "index.json"), "utf8").catch(() => undefined);
  return text === undefined ? undefined : (JSON.parse(text) as TranslationIndex);
}

/** The catalog as one language shows it. */
export interface Catalog {
  readonly taxonomy: Taxonomy;
  readonly listings: readonly Listing[];
  readonly categories: readonly CategoryCount[];
  readonly search: SearchProvider<Listing>;
  readonly describe: (ref: string, version: string, fallback: string) => string;
}

export function translateCatalog(registry: Registry, index: TranslationIndex | undefined, locale: Locale): Catalog {
  const describe = (ref: string, version: string, fallback: string) => index?.resources[`${ref}@${version}`] ?? fallback;
  const { taxonomy, listings, categories, search } = registry;
  if (index === undefined) return { taxonomy, listings, categories, search, describe };
  const name = (id: string, fallback: string) => index.categories[id] ?? fallback;
  const translated: Taxonomy = { ...taxonomy, categories: taxonomy.categories.map((category) => ({ ...category, name: name(category.id, category.name), aliases: [...(category.aliases ?? []), category.name.toLowerCase()] })) };
  const entries = listings.map((entry) => ({ ...entry, description: describe(entry.ref, entry.version, entry.description) }));
  return {
    taxonomy: translated,
    listings: entries,
    categories: groupCategories(categories.map((category) => ({ ...category, name: name(category.id, category.name) })), locale),
    search: createSearch(entries, translated),
    describe,
  };
}
