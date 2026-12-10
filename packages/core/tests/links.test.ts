/** Linked skills: link files, pinning, and verified downloads (ADR-0015). GitHub is simulated. */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { IndexedRelease, LinkRequest, LinksLock, LockOutcome } from "../src/index.ts";
import { LINKS_DIR, LINKS_LOCK, LINK_LIMITS, createRegistryReader, detectLicense, linkPage, loadLinked, lockLinks, nextVersion, parseLinkFile, parseRegistryIndex, parseYaml, readCurated, readLinked, readLinks, readLinksLock, serializeLinksLock, withoutChecks } from "../src/index.ts";
import { skillMd, taxonomy, tempDir } from "./helpers.ts";

const REPOSITORY = "https://github.com/Acme/skills";
const MIT = `MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software. The above copyright notice and this permission notice shall be included in all copies.`;
const EMPTY: LinksLock = { lockfileVersion: 1, links: [] };

interface Repository {
  files: Record<string, string>;
  commit: string;
  date: string;
  license?: { spdx: string; text?: string };
  tree?: { path: string; mode: string; type: string; size?: number; sha?: string }[];
  truncated?: boolean;
}

/** Answers like api.github.com and raw.githubusercontent.com, for one repository. */
function github(repository: Repository) {
  const requests: { url: string; authorization: string | null }[] = [];
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push({ url: url.href, authorization: new Headers(init?.headers).get("authorization") });
    if (url.host === "raw.githubusercontent.com") {
      const prefix = `/Acme/skills/${repository.commit}/`;
      const content = url.pathname.startsWith(prefix) ? repository.files[decodeURIComponent(url.pathname.slice(prefix.length))] : undefined;
      return content === undefined ? new Response("", { status: 404 }) : new Response(content);
    }
    if (url.host !== "api.github.com") throw new Error(`unexpected host ${url.host}`);
    if (url.pathname.endsWith("/commits")) {
      const path = url.searchParams.get("path");
      const found = path === null || Object.keys(repository.files).some((file) => file.startsWith(`${path}/`));
      return json(found ? [{ sha: repository.commit, commit: { committer: { date: repository.date } } }] : []);
    }
    if (url.pathname.endsWith("/license")) {
      if (repository.license === undefined) return new Response("{}", { status: 404 });
      return json({ license: { spdx_id: repository.license.spdx }, content: Buffer.from(repository.license.text ?? "").toString("base64") });
    }
    const all = repository.tree ?? Object.entries(repository.files).map(([path, content]) => ({ path, mode: path.endsWith(".sh") ? "100755" : "100644", type: "blob", size: Buffer.byteLength(content), sha: "0".repeat(40) }));
    // A tree address may name a directory: `<commit>:<path>`.
    const at = /\/git\/trees\/[0-9a-f]{40}(?::(.+))?$/.exec(decodeURIComponent(url.pathname))?.[1];
    const tree = at === undefined ? all : all.filter((entry) => entry.path.startsWith(`${at}/`)).map((entry) => ({ ...entry, path: entry.path.slice(at.length + 1) }));
    return json({ truncated: repository.truncated ?? false, tree });
  }) as typeof globalThis.fetch;
  return { fetch, requests };
}

const repo = (overrides: Partial<Repository> = {}): Repository => ({
  files: { "skills/review/SKILL.md": skillMd("review"), "skills/review/scripts/run.sh": "echo hi\n", "README.md": "# Other\n" },
  commit: "a".repeat(40),
  date: "2026-03-04T10:00:00Z",
  license: { spdx: "MIT" },
  ...overrides,
});
const request = (path = "skills/review"): LinkRequest => ({ repository: REPOSITORY, path, category: "engineering", tags: ["code"] });
const lock = (repository: Repository, previous = EMPTY, options: { rescan?: boolean; path?: string } = {}) =>
  lockLinks([request(options.path)], previous, { fetch: github(repository).fetch, taxonomy, ...(options.rescan !== undefined ? { rescan: options.rescan } : {}) });
const pinned = (outcome: LockOutcome | undefined) => {
  if (outcome?.entry === undefined) throw new Error(outcome?.message ?? "no outcome");
  return outcome.entry.versions[0]!;
};

async function workspace(links: Record<string, string>, locked?: LinksLock): Promise<string> {
  const dir = await tempDir();
  await mkdir(join(dir, LINKS_DIR), { recursive: true });
  for (const [name, text] of Object.entries(links)) await writeFile(join(dir, LINKS_DIR, name), text);
  if (locked !== undefined) await writeFile(join(dir, LINKS_LOCK), serializeLinksLock(locked));
  return dir;
}
const LINK = `repository: ${REPOSITORY}\nskills:\n  - path: skills/review\n    category: engineering\n    tags: [code]\n    name: Review Title\n`;

async function entry(repository = repo()): Promise<IndexedRelease> {
  const { lock: locked } = await lock(repository);
  const { releases } = await readLinked(await workspace({ "acme.yaml": LINK }, locked), taxonomy);
  return releases[0]!;
}

describe("link files", () => {
  it("reads every skill, and reports all problems at once", async () => {
    expect(parseLinkFile(LINK, "x")).toEqual([{ repository: REPOSITORY, path: "skills/review", category: "engineering", tags: ["code"], name: "Review Title" }]);
    expect(() => parseLinkFile(LINK.replace("skills/review", "../review"), "x")).toThrow("not a directory path");
    expect(() => parseLinkFile(LINK.replace("github.com", "example.com"), "x")).toThrow("x:");
    expect(() => parseLinkFile(LINK.replace("Acme/skills", "Acme/.."), "x")).toThrow("not a GitHub repository URL");
    const dir = await workspace({ "a.yaml": LINK, "b.yaml": LINK.replace("Acme", "acme").replace("category: engineering", "category: cooking"), "c.yaml": "repository: nowhere\n" });
    const problem = await readLinks(dir, taxonomy).then(() => "", (error: Error) => error.message);
    expect(problem).toContain("unknown category 'cooking'");
    expect(problem).toContain("listed more than once");
    expect(problem).toContain("links/c.yaml");
    expect(await readLinks(await tempDir(), taxonomy)).toEqual([]);
  });

  it("publishes pinned skills only, and refuses two skills with one reference", async () => {
    const twice = `${LINK}  - path: copy/review\n    category: ai\n`;
    const { lock: locked } = await lock(repo());
    const { releases, pending } = await readLinked(await workspace({ "acme.yaml": twice }, locked), taxonomy);
    expect(releases[0]).toMatchObject({
      ref: "skill/acme/review", version: "2026.3.4", origin: "linked", attribution: { mode: "github", name: "Acme" },
      manifest: { name: "Review Title", license: "MIT", categories: ["engineering"], tags: ["code"], updated: "2026-03-04" },
    });
    expect(pending.map((link) => link.path)).toEqual(["copy/review"]);
    const both: LinksLock = { lockfileVersion: 1, links: [...locked.links, { ...locked.links[0]!, path: "copy/review" }] };
    await expect(readLinked(await workspace({ "acme.yaml": twice }, both), taxonomy)).rejects.toThrow("list only one of them");
  });

  it("are part of the curated content of a publisher workspace", async () => {
    const { lock: locked } = await lock(repo());
    const dir = await workspace({ "acme.yaml": LINK }, locked);
    await writeFile(join(dir, "map.config.json"), JSON.stringify({ registry: { role: "publisher" } }));
    await writeFile(join(dir, "taxonomy.yaml"), "version: 1\ncategories:\n  - id: engineering\n    name: Engineering\n");
    expect((await readCurated(dir)).linked.map((release) => release.ref)).toEqual(["skill/acme/review"]);
  });
});

describe("pinning", () => {
  it("records the commit, every digest, the license, scripts, and checks", async () => {
    const server = github(repo());
    const { outcomes } = await lockLinks([request()], EMPTY, { fetch: server.fetch, taxonomy, token: "secret" });
    expect(outcomes[0]).toMatchObject({ status: "added", entry: { ref: "skill/acme/review" } });
    const version = pinned(outcomes[0]);
    expect(version).toMatchObject({ version: "2026.3.4", commit: "a".repeat(40), license: "MIT", installable: true, scripts: ["scripts/run.sh"] });
    expect(version.files.map((file) => [file.path, file.executable])).toEqual([["SKILL.md", undefined], ["scripts/run.sh", true]]);
    expect(version.checks!.length).toBeGreaterThan(5);
    // The token belongs to the API only.
    for (const { url, authorization } of server.requests) expect(authorization).toBe(url.startsWith("https://api.github.com/") ? "Bearer secret" : null);
  });

  it("uses the closest license, and lists a skill without an open one", async () => {
    const licenseOf = async (overrides: Partial<Repository>) => {
      const { license, installable } = pinned((await lock(repo(overrides))).outcomes[0]);
      return [license, installable];
    };
    const skill = (extra: string) => ({ "skills/review/SKILL.md": skillMd("review", undefined, extra) });
    expect(await licenseOf({ files: { ...skill("license: Apache-2.0\n"), "skills/review/LICENSE": MIT } })).toEqual(["MIT", true]);
    expect(await licenseOf({ files: { ...skill(""), "skills/review/LICENSE.txt": "All rights reserved." } })).toEqual(["LicenseRef-Custom", false]);
    expect(await licenseOf({ files: skill("license: Apache-2.0\n") })).toEqual(["Apache-2.0", true]);
    expect(await licenseOf({ license: { spdx: "GPL-3.0" } })).toEqual(["GPL-3.0-only", true]);
    expect(await licenseOf({ license: { spdx: "NOASSERTION", text: MIT } })).toEqual(["MIT", true]);
    expect(await licenseOf({ license: { spdx: "NOASSERTION", text: "Ask us." } })).toEqual(["LicenseRef-Custom", false]);
    const { license: _license, ...unlicensed } = repo();
    expect(pinned((await lock(unlicensed)).outcomes[0])).toMatchObject({ installable: false });
    expect(pinned((await lock(unlicensed)).outcomes[0]).license).toBeUndefined();
  });

  it("does not recognize a license text with additions", () => {
    expect(detectLicense(MIT)).toBe("MIT");
    expect(detectLicense(`${MIT}\n${"Commercial use needs a separate agreement. ".repeat(40)}`)).toBeUndefined();
  });

  it("adds a version when the author changes the skill, and keeps it otherwise", async () => {
    const first = await lock(repo());
    expect((await lock(repo(), first.lock)).outcomes[0]!.status).toBe("unchanged");
    // A new commit with the same files is not a new version.
    expect((await lock(repo({ commit: "b".repeat(40), date: "2026-04-01T00:00:00Z" }), first.lock)).outcomes[0]).toMatchObject({ status: "unchanged", entry: { versions: [{ version: "2026.3.4", commit: "a".repeat(40) }] } });
    const changed = repo({ commit: "c".repeat(40), files: { "skills/review/SKILL.md": skillMd("review", "New text.") } });
    const second = await lock(changed, first.lock);
    expect(second.outcomes[0]!.status).toBe("updated");
    expect(second.lock.links[0]!.versions.map((version) => version.version)).toEqual(["2026.3.5", "2026.3.4"]);
    expect((await lock(changed, second.lock, { rescan: true })).lock.links[0]!.versions).toHaveLength(2);
    expect(nextVersion("2026-11-02T00:00:00Z", "2026.10.31")).toBe("2026.11.2");
    expect(nextVersion("2025-01-01T00:00:00Z", "2026.10.31")).toBe("2026.10.32");
  });

  it("keeps earlier versions when a skill cannot be read", async () => {
    const first = await lock(repo());
    const gone = await lock(repo({ files: {} }), first.lock);
    expect(gone.outcomes[0]).toMatchObject({ status: "failed", message: expect.stringContaining("not found") as string });
    expect(gone.lock).toEqual(first.lock);
  });

  it("refuses links, submodules, incomplete lists, large skills, and invalid ones", async () => {
    const blob = { path: "skills/review/SKILL.md", mode: "100644", type: "blob", size: 10, sha: "0".repeat(40) };
    const reason = async (overrides: Partial<Repository>, path?: string) => (await lock(repo(overrides), EMPTY, path !== undefined ? { path } : {})).outcomes[0]!;
    for (const tree of [
      [blob, { ...blob, path: "skills/review/link", mode: "120000" }],
      [blob, { ...blob, path: "skills/review/module", mode: "160000", type: "commit" }],
      [{ ...blob, size: LINK_LIMITS.bytes + 1 }],
      Array.from({ length: LINK_LIMITS.files + 1 }, (_, index) => ({ ...blob, path: `skills/review/${index}.md` })),
    ]) expect(await reason({ tree })).toMatchObject({ status: "failed" });
    expect(await reason({ truncated: true })).toMatchObject({ status: "failed" });
    expect(await reason({ files: { "skills/review/README.md": "x" } })).toMatchObject({ status: "failed", message: "the directory has no SKILL.md" });
    expect(await reason({ files: { "skills/review/SKILL.md": "no frontmatter" } })).toMatchObject({ status: "failed" });
  });

  it("reads a skill at the top of a repository", async () => {
    const { outcomes } = await lock(repo({ files: { "SKILL.md": skillMd("solo") } }), EMPTY, { path: "." });
    expect(outcomes[0]!.entry!.ref).toBe("skill/acme/solo");
    expect(linkPage({ repository: REPOSITORY, commit: "a".repeat(40), path: "." })).toBe(`${REPOSITORY}/tree/${"a".repeat(40)}`);
    expect(linkPage({ repository: REPOSITORY, commit: "a".repeat(40), path: "." }, "a b.md")).toBe(`${REPOSITORY}/blob/${"a".repeat(40)}/a%20b.md`);
  });
});

describe("the lockfile", () => {
  it("survives a round trip, and is rejected after an edit by hand", async () => {
    const { lock: locked } = await lock(repo());
    const dir = await workspace({}, locked);
    expect(await readLinksLock(dir)).toEqual(locked);
    expect(await readLinksLock(await tempDir())).toEqual(EMPTY);
    const text = serializeLinksLock(locked);
    for (const [from, to] of [["a".repeat(40), "main"], ["scripts/run.sh\",\"sha", "../run.sh\",\"sha"], [REPOSITORY, "https://example.com/a/b"], [`"lockfileVersion": 1`, `"lockfileVersion": 2`]]) {
      expect(text).toContain(from);
      await writeFile(join(dir, LINKS_LOCK), text.replace(from!, to!));
      await expect(readLinksLock(dir)).rejects.toThrow();
    }
  });
});

describe("downloading", () => {
  it("rebuilds exactly the pinned files with the registry's metadata", async () => {
    const { release, resource } = await loadLinked(await entry(), { fetch: github(repo()).fetch });
    expect(resource.manifest).toMatchObject({ name: "Review Title", license: "MIT", version: "2026.3.4" });
    expect(release.files.map((file) => file.path)).toEqual(["SKILL.md", "scripts/run.sh"]);
  });

  it("refuses substituted, longer, or missing content", async () => {
    const target = await entry();
    const load = (files: Record<string, string>) => loadLinked(target, { fetch: github(repo({ files })).fetch });
    const { files } = repo();
    await expect(load({ ...files, "skills/review/scripts/run.sh": "echo no\n" })).rejects.toThrow("does not match the registry");
    await expect(load({ ...files, "skills/review/scripts/run.sh": "echo much longer\n" })).rejects.toThrow("larger than expected");
    await expect(load({})).rejects.toThrow("removed the repository or made it private");
  });

  it("refuses a skill that may only be listed, and says why", async () => {
    const { license: _license, ...unlicensed } = repo();
    await expect(loadLinked(await entry(unlicensed), { fetch: github(repo()).fetch })).rejects.toThrow("the author states no license");
    await expect(loadLinked(await entry(repo({ license: { spdx: "NOASSERTION" } })), { fetch: github(repo()).fetch })).rejects.toThrow("does not allow MAP to distribute it");
  });

  it("works from registry.json, which is checked when it is read", async () => {
    const target = withoutChecks(await entry());
    expect(target.link).not.toHaveProperty("checks");
    const raw = (release: unknown) => ({ schemaVersion: 1, taxonomy, releases: [release], verifications: [], revocations: [] });
    const index = parseRegistryIndex(raw(target));
    const { resource } = await createRegistryReader(index, { fetch: github(repo()).fetch }).load(target.ref, target.version);
    expect(resource.manifest.id).toBe("acme/review");
    await expect(createRegistryReader(index, {}).load(target.ref, target.version)).rejects.toThrow("network is turned off");
    expect(() => parseRegistryIndex(raw({ ...target, link: { ...target.link, commit: "main" } }))).toThrow("malformed commit");
    expect(() => parseRegistryIndex(raw({ ...target, link: { ...target.link, files: [target.link!.files[0]] } }))).toThrow("does not match the integrity digest");
  });
});

describe("frontmatter written by other authors", () => {
  it("may start a value on the line after its key", () => {
    expect(parseYaml("description:\n  Patterns that scale.\n  Use when refactoring.\nlicense: MIT\n")).toEqual({ description: "Patterns that scale. Use when refactoring.", license: "MIT" });
  });
});
