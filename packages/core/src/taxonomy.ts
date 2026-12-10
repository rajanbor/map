/** The subject taxonomy: hierarchical categories, aliases, deprecations, and synonyms. */

import taxonomySchema from "../../../library/schemas/taxonomy.schema.json" with { type: "json" };
import { validateJson } from "./json-schema.ts";
import { parseYaml } from "./yaml.ts";

export interface Category {
  /** Slash-separated path, e.g. "engineering/frontend". */
  readonly id: string;
  readonly name: string;
  readonly aliases?: readonly string[];
  /** First segment of pattern ids in this category, e.g. "retrieval". */
  readonly patternCategory?: string;
  /** Set when the category is deprecated. */
  readonly replacedBy?: string;
}

export interface Taxonomy {
  readonly version: 1;
  readonly categories: readonly Category[];
  readonly synonyms?: ReadonlyArray<{ readonly terms: readonly string[] }>;
}

export function parseTaxonomy(yaml: string): Taxonomy {
  return validateTaxonomy(parseYaml(yaml));
}

export function validateTaxonomy(data: unknown): Taxonomy {
  const errors = validateJson(data, taxonomySchema);
  if (errors.length > 0) throw new Error(`taxonomy: ${errors[0]}`);
  const taxonomy = data as Taxonomy;
  const ids = new Set<string>();
  for (const category of taxonomy.categories) {
    if (ids.has(category.id)) throw new Error(`taxonomy: duplicate category '${category.id}'`);
    ids.add(category.id);
  }
  const names = new Map<string, string>();
  for (const category of taxonomy.categories) {
    const parent = category.id.split("/").slice(0, -1).join("/");
    if (parent !== "" && !ids.has(parent)) throw new Error(`taxonomy: '${category.id}' has no parent '${parent}'`);
    if (category.replacedBy !== undefined) {
      const target = taxonomy.categories.find((entry) => entry.id === category.replacedBy);
      if (target === undefined) throw new Error(`taxonomy: '${category.id}' is replaced by unknown category '${category.replacedBy}'`);
      if (target.replacedBy !== undefined) throw new Error(`taxonomy: '${category.id}' is replaced by deprecated category '${target.id}'`);
    }
    for (const alias of [...(category.aliases ?? []), ...(category.patternCategory !== undefined ? [category.patternCategory] : [])]) {
      const owner = names.get(alias);
      if (owner !== undefined && owner !== category.id) throw new Error(`taxonomy: alias '${alias}' is used by '${owner}' and '${category.id}'`);
      if (ids.has(alias) && alias !== category.id && category.patternCategory !== alias) {
        throw new Error(`taxonomy: alias '${alias}' is also a category id`);
      }
      names.set(alias, category.id);
    }
  }
  return taxonomy;
}

/** Resolve an id or alias to its current category, following deprecations. */
export function resolveCategory(taxonomy: Taxonomy, value: string): Category | undefined {
  const text = value.trim().toLowerCase();
  const found =
    taxonomy.categories.find((category) => category.id === text) ??
    taxonomy.categories.find((category) => category.aliases?.includes(text) === true || category.patternCategory === text);
  if (found?.replacedBy === undefined) return found;
  return taxonomy.categories.find((category) => category.id === found.replacedBy);
}

/** The category for a pattern id's first segment. */
export function categoryForPattern(taxonomy: Taxonomy, patternCategory: string): Category | undefined {
  return taxonomy.categories.find((category) => category.patternCategory === patternCategory);
}

/** True when `category` is `ancestor` or below it. */
export function isWithin(category: string, ancestor: string): boolean {
  return category === ancestor || category.startsWith(`${ancestor}/`);
}

export function activeCategories(taxonomy: Taxonomy): readonly Category[] {
  return taxonomy.categories.filter((category) => category.replacedBy === undefined);
}
