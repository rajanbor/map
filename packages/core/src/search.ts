/**
 * Resource search, shared by the CLI, website, API, and MCP adapter.
 *
 * `SearchProvider` is the boundary: today's provider is an in-memory lexical index with
 * typo tolerance and needs no external service. A semantic or hybrid provider can
 * implement the same interface. Verification and popularity never change relevance; they
 * are separate filters and sort orders.
 */

import type { Taxonomy } from "./taxonomy.ts";
import { isWithin, resolveCategory } from "./taxonomy.ts";

export interface SearchDocument {
  readonly ref: string;
  readonly type: string;
  readonly name: string;
  readonly description: string;
  readonly categories: readonly string[];
  readonly tags: readonly string[];
  readonly aliases: readonly string[];
  readonly verified: boolean;
  readonly votes: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type SortOrder = "relevance" | "popular" | "newest" | "updated";
export const SORT_ORDERS: readonly SortOrder[] = ["relevance", "popular", "newest", "updated"];

export interface SearchQuery {
  readonly text?: string;
  readonly type?: string;
  readonly category?: string;
  readonly tag?: string;
  readonly verified?: boolean;
  readonly sort?: SortOrder;
  readonly limit?: number;
  readonly offset?: number;
}

export interface SearchHit<T extends SearchDocument> {
  readonly document: T;
  readonly score: number;
}

export interface SearchResult<T extends SearchDocument> {
  readonly total: number;
  readonly hits: ReadonlyArray<SearchHit<T>>;
  /** True when no document matched every term and partial matches are shown instead. */
  readonly partial: boolean;
}

export interface SearchProvider<T extends SearchDocument> {
  search(query: SearchQuery): SearchResult<T>;
}

/** Field weights. Names matter most; descriptions only break ties. Documented in docs/. */
const WEIGHTS = { name: 10, alias: 8, id: 7, tag: 6, category: 4, description: 2 } as const;
const QUALITY = { exact: 1, prefix: 0.75, substring: 0.45, fuzzy: 0.35 } as const;

interface Field {
  readonly weight: number;
  readonly tokens: readonly string[];
}

interface Indexed<T> {
  readonly document: T;
  readonly fields: readonly Field[];
  readonly name: string;
  readonly categories: readonly string[];
}

export function createSearch<T extends SearchDocument>(documents: readonly T[], taxonomy: Taxonomy): SearchProvider<T> {
  const synonyms = new Map<string, readonly string[]>();
  for (const { terms } of taxonomy.synonyms ?? []) for (const term of terms) synonyms.set(normalize(term), terms.map(normalize));

  const indexed = documents.map((document): Indexed<T> => {
    const categories = document.categories.map((id) => resolveCategory(taxonomy, id)).filter((category) => category !== undefined);
    return {
      document,
      name: normalize(document.name),
      categories: categories.map((category) => category.id),
      fields: [
        { weight: WEIGHTS.name, tokens: tokenize(document.name) },
        { weight: WEIGHTS.alias, tokens: document.aliases.flatMap(tokenize) },
        { weight: WEIGHTS.id, tokens: tokenize(document.ref) },
        { weight: WEIGHTS.tag, tokens: document.tags.flatMap(tokenize) },
        { weight: WEIGHTS.category, tokens: categories.flatMap((category) => [category.name, ...(category.aliases ?? [])]).flatMap(tokenize) },
        { weight: WEIGHTS.description, tokens: tokenize(document.description) },
      ],
    };
  });

  return {
    search(query) {
      const category = query.category === undefined ? undefined : (resolveCategory(taxonomy, query.category)?.id ?? query.category);
      const pool = indexed.filter(
        ({ document, categories }) =>
          (query.type === undefined || document.type === query.type) &&
          (category === undefined || categories.some((id) => isWithin(id, category))) &&
          (query.tag === undefined || document.tags.includes(query.tag)) &&
          (query.verified !== true || document.verified),
      );
      const text = normalize((query.text ?? "").slice(0, 200));
      const terms = tokenize(text).slice(0, 12);
      let hits: Array<SearchHit<T>>;
      let partial = false;
      if (terms.length === 0) hits = pool.map(({ document }) => ({ document, score: 0 }));
      else {
        // A synonym phrase replaces the whole query, e.g. "rag" also searches
        // "retrieval augmented generation" at a lower weight.
        const variants = (synonyms.get(text) ?? []).filter((phrase) => phrase !== text).map(tokenize);
        const scored = pool.map((entry) => {
          const own = scoreTerms(entry, terms);
          const alternatives = variants.map((variant) => scoreTerms(entry, variant)).filter((s) => s.matched === s.total);
          const synonym = Math.max(0, ...alternatives.map((s) => s.score * 0.7));
          const phrase = entry.name === text ? 20 : entry.name.startsWith(text) ? 6 : 0;
          return { document: entry.document, score: Math.max(own.score + phrase, synonym), complete: own.matched === own.total || synonym > 0 };
        });
        const complete = scored.filter((hit) => hit.complete && hit.score > 0);
        partial = complete.length === 0 && terms.length > 1;
        hits = (partial ? scored.filter((hit) => hit.score > 0) : complete).map(({ document, score }) => ({ document, score }));
      }
      hits.sort(comparator(query.sort ?? "relevance", terms.length > 0));
      const offset = Math.max(0, query.offset ?? 0);
      return { total: hits.length, hits: hits.slice(offset, offset + Math.max(0, query.limit ?? 50)), partial };
    },
  };
}

function comparator<T extends SearchDocument>(sort: SortOrder, hasText: boolean) {
  const byName = (a: SearchHit<T>, b: SearchHit<T>) => a.document.name.localeCompare(b.document.name) || a.document.ref.localeCompare(b.document.ref);
  const byScore = (a: SearchHit<T>, b: SearchHit<T>) => b.score - a.score;
  const byDate = (key: "createdAt" | "updatedAt") => (a: SearchHit<T>, b: SearchHit<T>) => b.document[key].localeCompare(a.document[key]);
  return (a: SearchHit<T>, b: SearchHit<T>): number => {
    if (sort === "popular") return b.document.votes - a.document.votes || byScore(a, b) || byName(a, b);
    if (sort === "newest") return byDate("createdAt")(a, b) || byName(a, b);
    if (sort === "updated") return byDate("updatedAt")(a, b) || byName(a, b);
    return hasText ? byScore(a, b) || byName(a, b) : byName(a, b);
  };
}

function scoreTerms(entry: Indexed<unknown>, terms: readonly string[]): { score: number; matched: number; total: number } {
  let score = 0;
  let matched = 0;
  for (const term of terms) {
    let best = 0;
    for (const field of entry.fields) {
      for (const token of field.tokens) best = Math.max(best, field.weight * quality(term, token, field.weight));
    }
    if (best > 0) matched += 1;
    score += best;
  }
  return { score, matched, total: terms.length };
}

function quality(term: string, token: string, weight: number): number {
  if (token === term) return QUALITY.exact;
  if (token.startsWith(term)) return QUALITY.prefix;
  if (term.length >= 3 && token.includes(term)) return QUALITY.substring;
  // Typos in descriptions match too many unrelated words to be useful.
  if (weight <= WEIGHTS.description || term.length < 4) return 0;
  const allowed = term.length >= 8 ? 2 : 1;
  // Compare against a prefix too, so a typo is tolerated while the word is being typed.
  return withinDistance(term, token, allowed) || (token.length > term.length && withinDistance(term, token.slice(0, term.length), allowed)) ? QUALITY.fuzzy : 0;
}

/** Damerau–Levenshtein distance (adjacent swaps count as one edit), bounded by `max`. */
export function withinDistance(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2]! + 1);
      current.push(value);
    }
    if (Math.min(...current) > max) return false;
    before = previous;
    previous = current;
  }
  return previous[b.length]! <= max;
}

function normalize(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
}

export function tokenize(text: string): string[] {
  return normalize(text).split(/[^\p{L}\p{N}+#]+/u).filter((token) => token !== "");
}

/** Resources similar to `ref`: declared relations first, then shared tags and categories. */
export function relatedResources<T extends SearchDocument>(documents: readonly T[], ref: string, declared: readonly string[], limit = 6): T[] {
  const self = documents.find((document) => document.ref === ref);
  const direct = declared.map((target) => documents.find((document) => document.ref === target)).filter((document) => document !== undefined);
  if (self === undefined) return direct.slice(0, limit);
  const scored = documents
    .filter((document) => document.ref !== ref && !direct.includes(document))
    .map((document) => ({
      document,
      score: document.tags.filter((tag) => self.tags.includes(tag)).length * 2 + document.categories.filter((category) => self.categories.includes(category)).length,
    }))
    .filter(({ score }) => score > 1)
    .sort((a, b) => b.score - a.score || a.document.name.localeCompare(b.document.name));
  return [...direct, ...scored.map(({ document }) => document)].slice(0, limit);
}
