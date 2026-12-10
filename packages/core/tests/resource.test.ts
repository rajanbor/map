import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildResource, discoverResources, mergeReleases, parseRef, parseRequest, parseTaxonomy, parseYaml, readCurated, resolveCategory, validateTaxonomy } from "../src/index.ts";
import { build, file, release, sample, taxonomy, tempDir } from "./helpers.ts";

describe("resource manifests", () => {
  it("normalizes every source form to the same model", () => {
    const manifest = sample("workflow/ship").manifest;
    const single = build("workflow", "ship", [file("ship.md", "---\ntype: workflow\ndescription: Sample workflow/ship\nversion: 1.0.0\nlicense: MIT\ncategories: [ai]\n---\n# Ship\n")]).manifest;
    expect({ ...single, entrypoint: "README.md" }).toEqual(manifest);

    const skill = build("skill", "review", [file("SKILL.md", "---\nname: review\ndescription: Review code. Use on diffs.\nlicense: MIT\nmetadata:\n  version: \"2.0.0\"\n  category: testing\n  tags: review, diff\n---\nBody\n")]);
    expect(skill.form).toBe("agent-skill");
    expect(skill.manifest).toMatchObject({ type: "skill", name: "Review", version: "2.0.0", categories: ["testing"], tags: ["review", "diff"], entrypoint: "SKILL.md" });

    const pattern = build("pattern", "retrieval/chunking", [file("README.md", "# C"), file("pattern.yaml", PATTERN)]);
    expect(pattern.manifest).toMatchObject({ description: "Split documents into passages for retrieval.", categories: ["ai/retrieval"], related: ["pattern/retrieval/reranking"], spec: { score: { complexity: 2 } } });
  });

  it("rejects trust claims, unknown fields, and mismatched identity", () => {
    const errors = (text: string) => buildResource("knowledge", "a", [file("README.md", "x"), file("map.yaml", text)]).errors.join("\n");
    expect(errors("description: d\nverified: true")).toContain("'verified' cannot be declared");
    expect(errors("description: d\nintegrity: sha256-x")).toContain("registry assigns it");
    expect(errors("description: d\ncolour: red")).toContain("$.colour is not allowed");
    expect(errors("description: d\nid: b")).toContain("directory is 'a'");
    expect(errors("description: d\ntype: skill")).toContain("directory holds type 'knowledge'");
    expect(errors("name: n")).toContain("$.description is required");
    expect(errors("description: d\ndependencies: [knowledge/a]")).toContain("cannot depend on itself");
    expect(errors("description: d\ndependencies: [robot/a]")).toContain("invalid resource reference");
    expect(errors("description: d\nentrypoint: missing.md")).toContain("does not exist");
    expect(errors("- list")).toContain("must contain a YAML mapping");
  });

  it("rejects unsafe paths, unknown types, and bad ids", () => {
    expect(buildResource("knowledge", "a", [file("../x", "")]).errors[0]).toContain("unsafe file path");
    expect(buildResource("robot", "a", []).errors[0]).toContain("unknown resource type");
    expect(buildResource("knowledge", "../a", []).errors[0]).toContain("not a valid resource id");
    expect(buildResource("skill", "a", [file("map.yaml", "description: d"), file("README.md", "x")]).errors).toContain("a skill requires SKILL.md");
    expect(buildResource("knowledge", "a", [file("README.md", "no frontmatter")]).errors[0]).toContain("needs YAML frontmatter");
  });

  it("parses canonical and bare references, and keeps ambiguity visible", () => {
    expect(parseRef("pattern/retrieval/chunking")).toEqual({ type: "pattern", id: "retrieval/chunking" });
    expect(parseRequest("retrieval/chunking@^1.0.0")).toMatchObject({ candidates: [{ type: "pattern" }], range: "^1.0.0" });
    expect(parseRequest("evaluation/llm-as-judge").candidates.map((entry) => entry.type)).toEqual(["evaluation", "pattern"]);
    expect(() => parseRef("../etc")).toThrow("invalid resource reference");
    expect(() => parseRequest("nope")).toThrow("expected <type>/<id>");
    expect(() => parseRequest("skill/a@")).toThrow("empty version");
  });
});

describe("YAML", () => {
  it("rejects prototype keys and text it cannot place", () => {
    expect(() => parseYaml("__proto__:\n  polluted: true")).toThrow();
    expect(() => parseYaml("a: 1\n   b: 2")).toThrow();
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });
});

describe("taxonomy", () => {
  it("follows aliases and deprecations", () => {
    expect(resolveCategory(taxonomy, "ui")?.id).toBe("engineering/frontend");
    expect(resolveCategory(taxonomy, "web")?.id).toBe("engineering/frontend");
    expect(resolveCategory(taxonomy, "retrieval")?.id).toBe("ai/retrieval");
    expect(resolveCategory(taxonomy, "nothing")).toBeUndefined();
  });

  it("rejects broken hierarchies", () => {
    const check = (categories: unknown[]) => () => validateTaxonomy({ version: 1, categories });
    expect(check([{ id: "a/b", name: "B" }])).toThrow("has no parent");
    expect(check([{ id: "a", name: "A" }, { id: "a", name: "A" }])).toThrow("duplicate category");
    expect(check([{ id: "a", name: "A", replacedBy: "z" }])).toThrow("unknown category");
    expect(check([{ id: "a", name: "A", aliases: ["x"] }, { id: "b", name: "B", aliases: ["x"] }])).toThrow("is used by");
    expect(() => parseTaxonomy("version: 2\ncategories: []")).toThrow("taxonomy:");
  });
});

describe("workspace discovery", () => {
  const config = (role?: string) => JSON.stringify({ registry: { source: "default", ...(role !== undefined ? { role } : {}) } });
  async function workspace(role?: string): Promise<string> {
    const dir = await tempDir();
    await mkdir(join(dir, "knowledge/terms"), { recursive: true });
    await writeFile(join(dir, "map.config.json"), config(role));
    await writeFile(join(dir, "taxonomy.yaml"), "version: 1\ncategories:\n  - id: ai\n    name: AI\n");
    await writeFile(join(dir, "knowledge/README.md"), "# Project docs, not a resource\n");
    await writeFile(join(dir, "knowledge/note.md"), "# Plain note\n");
    await writeFile(join(dir, "knowledge/single.md"), "---\ntype: knowledge\ndescription: One file\nversion: 1.0.0\nlicense: MIT\ncategories: [ai]\nupdated: 2026-01-01\n---\nText\n");
    await writeFile(join(dir, "knowledge/terms/map.yaml"), "description: Terms\nversion: 1.0.0\nlicense: MIT\ncategories: [ai]\nupdated: 2026-01-01\n");
    await writeFile(join(dir, "knowledge/terms/README.md"), "# Terms\n");
    return dir;
  }

  it("finds directories and single files, and ignores ordinary documents", async () => {
    const found = await discoverResources(await workspace());
    expect(found.map((entry) => [entry.ref, entry.errors])).toEqual([["knowledge/single", []], ["knowledge/terms", []]]);
  });

  it("reports symbolic links and duplicates", async () => {
    const dir = await workspace();
    await symlink("/etc/hosts", join(dir, "knowledge/terms/link"));
    await mkdir(join(dir, "evals/a"), { recursive: true });
    await mkdir(join(dir, "evaluations/a"), { recursive: true });
    for (const base of ["evals", "evaluations"]) {
      await writeFile(join(dir, base, "a/map.yaml"), "description: A\n");
      await writeFile(join(dir, base, "a/README.md"), "# A\n");
    }
    const found = await discoverResources(dir);
    expect(found.find((entry) => entry.ref === "knowledge/terms")!.errors[0]).toContain("symbolic link");
    expect(found.filter((entry) => entry.ref === "evaluation/a").every((entry) => entry.errors.some((error) => error.includes("more than once")))).toBe(true);
  });

  it("refuses to publish a workspace that is not a publisher", async () => {
    await expect(readCurated(await workspace())).rejects.toThrow("not a publisher workspace");
    await expect(readCurated(await workspace("consumer"))).rejects.toThrow("not a publisher workspace");
    expect((await readCurated(await workspace("publisher"))).releases.map((entry) => entry.ref)).toEqual(["knowledge/single", "knowledge/terms"]);
  });

  it("keeps old versions and rejects changed content without a version bump", () => {
    const first = release(sample("knowledge/a"));
    const second = release(sample("knowledge/a", "1.1.0"));
    expect(mergeReleases([first], [second]).map((entry) => entry.version)).toEqual(["1.0.0", "1.1.0"]);
    expect(mergeReleases([first], [first])).toHaveLength(1);
    expect(() => mergeReleases([first], [release(sample("knowledge/a", "1.0.0", { body: "edited" }))])).toThrow("without a version bump: knowledge/a@1.0.0");
  });
});

const PATTERN = `id: retrieval/chunking
name: Chunking
category: retrieval
version: 1.0.0
summary: >
  Split documents into passages
  for retrieval.
score:
  complexity: 2
  latency: 5
  cost: 5
  accuracyImpact: 5
  productionReadiness: 5
when_to_use:
  - Long documents
when_not_to_use:
  - Short notes
related:
  - retrieval/reranking
`;
