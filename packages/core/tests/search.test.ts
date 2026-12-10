import { describe, expect, it } from "vitest";
import type { SearchDocument } from "../src/index.ts";
import { createSearch, relatedResources, withinDistance } from "../src/index.ts";
import { taxonomy } from "./helpers.ts";

const doc = (ref: string, name: string, rest: Partial<SearchDocument> = {}): SearchDocument => ({
  ref, type: ref.split("/")[0]!, name, description: "", categories: [], tags: [], aliases: [], verified: false, votes: 0, createdAt: "2026-01-01", updatedAt: "2026-01-01", ...rest,
});
const documents = [
  doc("skill/react-engineering", "React Engineering", { description: "Components and hooks", categories: ["engineering/frontend"], tags: ["react", "typescript"], votes: 5, verified: true, createdAt: "2026-03-01" }),
  doc("pattern/retrieval/chunking", "Chunking", { description: "Split documents", categories: ["retrieval"], aliases: ["Text splitting"], tags: ["documents"], votes: 9 }),
  doc("knowledge/rag", "Retrieval Augmented Generation", { description: "Ground a model in documents", categories: ["ai"], tags: ["documents"], updatedAt: "2026-05-01" }),
];
const search = createSearch(documents, taxonomy);
const refs = (query: Parameters<typeof search.search>[0]) => search.search(query).hits.map((hit) => hit.document.ref);

describe("search", () => {
  it("matches names, aliases, tags, categories, and descriptions", () => {
    expect(refs({ text: "react" })).toEqual(["skill/react-engineering"]);
    expect(refs({ text: "text splitting" })).toEqual(["pattern/retrieval/chunking"]);
    expect(refs({ text: "typescript" })).toEqual(["skill/react-engineering"]);
    expect(refs({ text: "frontend" })).toEqual(["skill/react-engineering"]);
    expect(refs({ text: "hooks" })).toEqual(["skill/react-engineering"]);
  });

  it("tolerates partial words and typos", () => {
    expect(refs({ text: "chun" })).toEqual(["pattern/retrieval/chunking"]);
    expect(refs({ text: "chukning" })).toEqual(["pattern/retrieval/chunking"]);
    expect(refs({ text: "engneering" })).toContain("skill/react-engineering");
    expect(refs({ text: "zzzzzz" })).toEqual([]);
  });

  it("uses synonyms and falls back to partial matches", () => {
    expect(refs({ text: "rag" })[0]).toBe("knowledge/rag");
    const partial = search.search({ text: "chunking zzzzzz" });
    expect(partial.partial).toBe(true);
    expect(partial.hits[0]!.document.ref).toBe("pattern/retrieval/chunking");
  });

  it("filters by type, category ancestor, tag, and verification", () => {
    expect(refs({ type: "pattern" })).toEqual(["pattern/retrieval/chunking"]);
    expect(refs({ category: "engineering" })).toEqual(["skill/react-engineering"]);
    expect(refs({ category: "ui" })).toEqual(["skill/react-engineering"]);
    expect(refs({ category: "ai" })).toEqual(["pattern/retrieval/chunking", "knowledge/rag"]);
    expect(refs({ tag: "documents", verified: true })).toEqual([]);
    expect(refs({ category: "missing" })).toEqual([]);
  });

  it("sorts and pages without letting votes change relevance", () => {
    expect(refs({ sort: "popular" })[0]).toBe("pattern/retrieval/chunking");
    expect(refs({ sort: "newest" })[0]).toBe("skill/react-engineering");
    expect(refs({ sort: "updated" })[0]).toBe("knowledge/rag");
    expect(search.search({ limit: 1, offset: 1 })).toMatchObject({ total: 3, hits: [{}] });
    const boosted = createSearch(documents.map((entry) => ({ ...entry, votes: entry.ref === "knowledge/rag" ? 10_000 : 0 })), taxonomy);
    expect(boosted.search({ text: "chunking" }).hits[0]!.document.ref).toBe("pattern/retrieval/chunking");
  });

  it("measures adjacent swaps as one edit", () => {
    expect(withinDistance("ab", "ba", 1)).toBe(true);
    expect(withinDistance("kitten", "sitting", 2)).toBe(false);
  });

  it("finds related resources, declared ones first", () => {
    expect(relatedResources(documents, "pattern/retrieval/chunking", ["skill/react-engineering"]).map((entry) => entry.ref)).toEqual(["skill/react-engineering", "knowledge/rag"]);
  });
});
