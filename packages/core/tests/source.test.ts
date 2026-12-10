/** Git and local sources, publisher workspaces, and the registry v1 catalog. */

import { chmod, mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRegistryReader, mergeReleases, patternCatalog, readCurated, resolveSource, searchDocuments, validateSourceConfig } from "../src/index.ts";
import { build, file, gitIn, index, release, sample, taxonomy, tempDir } from "./helpers.ts";

async function tree(files: Record<string, string>): Promise<string> {
  const root = await tempDir();
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

describe("git sources", () => {
  it("pins a commit, reuses the cache, refreshes, and restores a locked revision", async () => {
    const url = await tree({ "a/SKILL.md": "one", "a/run.sh": "echo" });
    await chmod(join(url, "a/run.sh"), 0o755);
    await symlink("/etc/hosts", join(url, "a/link"));
    gitIn(url, "init", "-q", "-b", "main");
    gitIn(url, "add", "-A");
    gitIn(url, "commit", "-q", "-m", "one");
    const env = { MAP_HOME: await tempDir(), MAP_OFFLINE: "1" };
    const source = { id: "src", type: "git", url, ref: "main" } as const;
    const resolve = (options: { refresh?: boolean; revision?: string } = {}) => resolveSource(source, { projectRoot: url, env, ...options });

    const first = await resolve();
    expect(first.revision).toBe(gitIn(url, "rev-parse", "HEAD").trim());
    expect(Object.fromEntries(first.entries.map((entry) => [entry.path, entry.kind]))).toEqual({ "a/SKILL.md": "file", "a/link": "symlink", "a/run.sh": "executable" });
    expect((await first.read("a/SKILL.md")).toString()).toBe("one");
    await expect(first.read("../x")).rejects.toThrow("is not in");

    await writeFile(join(url, "a/SKILL.md"), "two");
    gitIn(url, "commit", "-qam", "two");
    expect((await resolve()).revision).toBe(first.revision);
    expect((await resolve({ refresh: true })).revision).not.toBe(first.revision);
    expect((await (await resolve({ revision: first.revision })).read("a/SKILL.md")).toString()).toBe("one");
    await expect(resolve({ revision: "main" })).rejects.toThrow("not a commit SHA");
    await expect(resolve({ revision: "0".repeat(40) })).rejects.toThrow("cannot fetch locked revision");
  });

  it("explains a missing source, and refuses the network when offline", async () => {
    const env = { MAP_HOME: await tempDir(), MAP_OFFLINE: "1" };
    await expect(resolveSource({ id: "x", type: "git", url: "https://example.invalid/r.git" }, { projectRoot: "/", env })).rejects.toThrow("MAP_OFFLINE");
  });
});

describe("local sources", () => {
  it("digest content and read regular files only", async () => {
    const root = await tree({ "a/SKILL.md": "one" });
    await symlink("SKILL.md", join(root, "a/link"));
    const resolve = () => resolveSource({ id: "local", type: "local", path: "." }, { projectRoot: root });
    const before = await resolve();
    await expect(before.read("a/link")).rejects.toThrow("not a regular file");
    expect((await before.read("a/SKILL.md")).toString()).toBe("one");
    await writeFile(join(root, "a/SKILL.md"), "two");
    expect((await resolve()).revision).not.toBe(before.revision);
    await expect(resolveSource({ id: "none", type: "local", path: "missing" }, { projectRoot: root })).rejects.toThrow("does not exist");
  });
});

describe("source configuration", () => {
  it("rejects anything that Git could read as an option or unsafe transport", () => {
    expect(validateSourceConfig({ id: "a", type: "git", url: "https://github.com/a/b.git", ref: "main" }, "s")).toMatchObject({ ref: "main" });
    expect(validateSourceConfig({ id: "a", type: "local", path: "../x" }, "s")).toEqual({ id: "a", type: "local", path: "../x" });
    for (const bad of [null, { id: "A B" }, { id: "a", type: "git" }, { id: "a", type: "git", url: "ext::sh -c id" }, { id: "a", type: "git", url: "--upload-pack=x" }, { id: "a", type: "git", url: "https://x.example/r", ref: "--exec" }, { id: "a", type: "git", url: "https://x.example/r", ref: 1 }, { id: "a", type: "local", path: "" }, { id: "a", type: "ftp" }, { id: "a", type: "local", path: "x", extra: 1 }]) {
      expect(() => validateSourceConfig(bad, "s"), JSON.stringify(bad)).toThrow();
    }
  });
});

describe("publisher workspaces", () => {
  it("refuse ordinary projects and report every problem", async () => {
    const files = (role: string, manifest: string) => ({ "map.config.json": JSON.stringify({ registry: { role } }), "taxonomy.yaml": "version: 1\ncategories:\n  - id: ai\n    name: AI\n", "knowledge/a/README.md": "x", "knowledge/a/map.yaml": manifest });
    const good = "description: d\nversion: 1.0.0\nlicense: MIT\ncategories: [ai]\nupdated: 2026-01-01\n";
    await expect(readCurated(await tree(files("project", good)))).rejects.toThrow("not a publisher workspace");
    expect((await readCurated(await tree(files("publisher", good)))).releases[0]).toMatchObject({ ref: "knowledge/a", publishedAt: "2026-01-01T00:00:00.000Z" });
    const attribution = async (author: string) => (await readCurated(await tree(files("publisher", good + author)))).releases[0]!.attribution;
    expect(await attribution("")).toEqual({ mode: "project", name: "Missing AI Patterns" });
    expect(await attribution("author:\n  type: github\n  name: Ada\n")).toEqual({ mode: "name", name: "Ada" });
    expect(await attribution("author:\n  type: anonymous\n")).toEqual({ mode: "anonymous" });
    await expect(readCurated(await tree(files("publisher", good.replace("[ai]", "[x]"))))).rejects.toThrow("unknown category 'x'");
    await expect(readCurated(await tree(files("publisher", good.replace("updated: 2026-01-01\n", ""))))).rejects.toThrow("needs an 'updated' date");
    await expect(readCurated(await tree(files("publisher", `${good}dependencies: [knowledge/b]\n`)))).rejects.toThrow("is not in this workspace");
    await expect(readCurated(await tree(files("publisher", good.replace("version: 1.0.0\n", ""))))).rejects.toThrow("needs a version");
  });

  it("keep earlier versions and refuse changed ones", () => {
    const one = release(sample("knowledge/a"));
    const two = release(sample("knowledge/a", "1.1.0"));
    expect(mergeReleases([one], [two]).map((entry) => entry.version)).toEqual(["1.0.0", "1.1.0"]);
    expect(() => mergeReleases([one], [release(sample("knowledge/a", "1.0.0", { body: "changed" }))])).toThrow("without a version bump");
  });
});

describe("registry v1 catalog", () => {
  it("combines planned entries with written patterns", () => {
    const pattern = build("pattern", "retrieval/chunking", [
      file("pattern.yaml", "id: retrieval/chunking\nname: Chunking\ncategory: retrieval\nstatus: published\nversion: 1.0.0\nlicense: MIT\nsummary: Split documents into passages for retrieval.\nscore:\n  complexity: 2\n  latency: 5\n  cost: 5\n  accuracyImpact: 5\n  productionReadiness: 5\nmaturity: established\nalso_known_as: [Splitting]\nrelated: [retrieval/reranking]\nwhen_to_use: [long text]\nwhen_not_to_use: [short text]\n"),
      file("README.md", "x"),
      file("prompt.md", "p"),
    ]);
    const roadmap = "# Roadmap\n\n- ✅ Ignored\n\n## Retrieval\n\n- ✅ [Chunking](x)\n- ⬜ Reranking (cross-encoder)\n- 🟡 Tracing / Spans\n- unknown\n\n## Other\n\n- ⬜ Skipped\n";
    const entries = patternCatalog(roadmap, taxonomy, [release(pattern), release(sample("knowledge/a"))]);
    expect(entries.map((entry) => [entry.id, entry.status])).toEqual([["retrieval/chunking", "published"], ["retrieval/reranking", "planned"], ["retrieval/tracing", "in-progress"]]);
    expect(entries[0]).toMatchObject({ alsoKnownAs: ["Splitting"], related: ["retrieval/reranking"], files: { "prompt.md": "p" }, whenToUse: ["long text"] });
  });
});

describe("registry reader", () => {
  it("prefers the newest stable version that is not revoked", () => {
    const releases = ["1.0.0", "1.1.0", "2.0.0-beta.1"].map((version, day) => release(sample("knowledge/a", version), `2026-01-0${day + 1}T00:00:00.000Z`));
    const revoke = (version: string) => ({ ref: "knowledge/a", version, reason: "Broken", revokedAt: "2026-02-01T00:00:00.000Z" });
    expect(createRegistryReader(index(releases)).latest("knowledge/a")!.version).toBe("1.1.0");
    expect(createRegistryReader(index(releases, { revocations: [revoke("1.1.0")] })).latest("knowledge/a")!.version).toBe("1.0.0");
    expect(searchDocuments(createRegistryReader(index(releases)), () => 3)[0]).toMatchObject({ votes: 3, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-03T00:00:00.000Z" });
    expect(searchDocuments(createRegistryReader(index(releases, { revocations: releases.map((entry) => revoke(entry.version)) })))).toEqual([]);
  });
});
