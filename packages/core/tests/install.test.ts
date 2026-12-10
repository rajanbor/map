import { mkdir, readFile, readdir, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Release } from "../src/index.ts";
import { compareVersions, createRegistryReader, diffFiles, highest, parseMapLock, planInstall, readInstalled, readMapLock, removeResources, resolveDependencies, satisfies } from "../src/index.ts";
import { file, index, release, sample, tempDir } from "./helpers.ts";

const none = { scripts: false, risky: false };
const options = { approve: none, force: false, registryName: "test" };
const reader = (releases: Release[], rest = {}) => createRegistryReader(index(releases, rest));

describe("versions", () => {
  it("orders versions and matches ranges", () => {
    expect(highest(["1.10.0", "1.2.0", "1.10.0-beta.2"])).toBe("1.10.0");
    expect(compareVersions("1.0.0-alpha", "1.0.0-alpha.1")).toBe(-1);
    expect(compareVersions("1.0.0-2", "1.0.0-10")).toBe(-1);
    expect(["1.2.3", "1.9.0", "2.0.0"].map((version) => satisfies(version, "^1.2.3"))).toEqual([true, true, false]);
    expect(satisfies("0.2.5", "^0.2.1")).toBe(true);
    expect(satisfies("0.3.0", "^0.2.1")).toBe(false);
    expect(satisfies("1.2.9", "~1.2.3")).toBe(true);
    expect(satisfies("2.0.0-beta", ">=1.0.0")).toBe(false);
    expect(() => satisfies("1.0.0", "latest")).toThrow("unsupported version range");
  });
});

describe("dependency resolution", () => {
  const source = (graph: Record<string, Record<string, Record<string, string>>>, revoked: string[] = []) => ({
    versions: (ref: string) => Object.keys(graph[ref] ?? {}),
    isRevoked: (ref: string, version: string) => revoked.includes(`${ref}@${version}`),
    dependencies: async (ref: string, version: string) => Object.entries(graph[ref]![version]!).map(([dependency, range]) => ({ ref: dependency, range })),
  });
  const solve = async (range: string, graph: Parameters<typeof source>[0], revoked?: string[]) =>
    Object.fromEntries((await resolveDependencies([{ ref: "a", range, from: "you" }], source(graph, revoked))).map(({ ref, version }) => [ref, version]));

  it("picks the highest version that satisfies everyone", async () => {
    const graph = { a: { "1.0.0": { b: "*", c: "*" } }, b: { "1.0.0": { c: "^1.0.0" } }, c: { "1.0.0": {}, "1.5.0": {}, "2.0.0": {} } };
    expect(await solve("*", graph)).toEqual({ a: "1.0.0", b: "1.0.0", c: "1.5.0" });
  });

  it("handles cycles", async () => {
    expect(await solve("*", { a: { "1.0.0": { b: "*" } }, b: { "1.0.0": { a: "*" } } })).toEqual({ a: "1.0.0", b: "1.0.0" });
  });

  it("skips revoked versions and explains failures", async () => {
    const graph = { a: { "1.0.0": {}, "1.1.0": {} } };
    expect(await solve("*", graph, ["a@1.1.0"])).toEqual({ a: "1.0.0" });
    await expect(solve("1.1.0", graph, ["a@1.1.0"])).rejects.toThrow("has been revoked");
    await expect(solve("^2.0.0", graph)).rejects.toThrow("available: 1.0.0, 1.1.0");
    await expect(solve("*", { a: { "1.0.0": { z: "*" } } })).rejects.toThrow("'z' is not in the registry; required by a@1.0.0");
    await expect(solve("*", { a: { "1.0.0": { b: "^1.0.0", c: "*" } }, b: { "1.0.0": {}, "2.0.0": {} }, c: { "1.0.0": { b: "^2.0.0" } } })).rejects.toThrow("no version of 'b' satisfies");
  });
});

describe("installation", () => {
  const glossary = release(sample("knowledge/glossary"));
  const flow = release(sample("workflow/ship", "1.0.0", { manifest: "dependencies: [knowledge/glossary@^1.0.0]\n" }));

  it("installs dependencies, writes the lock, and is idempotent", async () => {
    const root = await tempDir();
    const registry = reader([glossary, flow]);
    const plan = await planInstall(root, registry, [{ ref: "workflow/ship" }], options);
    expect(await readdir(root)).toEqual([]); // planning writes nothing
    expect((await plan.apply()).map((entry) => [entry.ref, entry.action, entry.direct])).toEqual([["knowledge/glossary", "install", false], ["workflow/ship", "install", true]]);
    expect(await readFile(join(root, ".map/workflows/ship/README.md"), "utf8")).toContain("workflow/ship 1.0.0");
    const lock = await readMapLock(root);
    expect(lock.resources["knowledge/glossary"]!.requested).toBeUndefined();
    const text = await readFile(join(root, ".map/map.lock"), "utf8");
    expect((await (await planInstall(root, registry, [{ ref: "workflow/ship" }], options)).apply())[0]!.action).toBe("unchanged");
    expect(await readFile(join(root, ".map/map.lock"), "utf8")).toBe(text);

    expect((await removeResources(root, ["knowledge/glossary"], { force: false }))[0]).toMatchObject({ status: "conflict", message: "knowledge/glossary is required by workflow/ship" });
    expect((await removeResources(root, ["workflow/ship"], { force: false })).map((entry) => [entry.ref, entry.status])).toEqual([["workflow/ship", "removed"], ["knowledge/glossary", "removed"]]);
    expect((await readMapLock(root)).resources).toEqual({});
  });

  it("protects local changes, and updates only on request", async () => {
    const root = await tempDir();
    await (await planInstall(root, reader([glossary]), [{ ref: "knowledge/glossary", range: "^1.0.0" }], options)).apply();
    const newer = reader([glossary, release(sample("knowledge/glossary", "1.1.0")), release(sample("knowledge/glossary", "2.0.0"))]);
    expect((await planInstall(root, newer, [{ ref: "knowledge/glossary", range: "^1.0.0" }], options)).resources[0]!.version).toBe("1.0.0");
    const update = { ...options, update: new Set(["knowledge/glossary"]) };

    const path = join(root, ".map/knowledge/glossary/README.md");
    const original = await readFile(path);
    await writeFile(path, "my edit");
    const blocked = await planInstall(root, newer, [{ ref: "knowledge/glossary" }], update);
    expect(blocked.ok).toBe(false);
    expect(blocked.resources[0]!.reason).toContain("files changed since installation");
    await expect(blocked.apply()).rejects.toThrow("conflicts or missing approvals");
    expect(await readFile(path, "utf8")).toBe("my edit");

    await writeFile(path, original);
    await writeFile(join(root, ".map/knowledge/glossary/NOTES.md"), "mine");
    expect((await (await planInstall(root, newer, [{ ref: "knowledge/glossary" }], update)).apply())[0]).toMatchObject({ action: "update", from: "1.0.0", version: "1.1.0" });
    expect(await readFile(join(root, ".map/knowledge/glossary/NOTES.md"), "utf8")).toBe("mine");
    const lock = await readMapLock(root);
    expect(diffFiles(await readInstalled(root, "knowledge/glossary", lock.resources["knowledge/glossary"]!), glossary.files.map((entry) => file(entry.path, entry.content))).map((change) => change.status)).toEqual(["changed", "changed"]);
  });

  it("backs up an unowned directory only with force", async () => {
    const root = await tempDir();
    await mkdir(join(root, ".map/knowledge/glossary"), { recursive: true });
    await writeFile(join(root, ".map/knowledge/glossary/README.md"), "handwritten");
    const registry = reader([glossary]);
    expect((await planInstall(root, registry, [{ ref: "knowledge/glossary" }], options)).ok).toBe(false);
    const [applied] = await (await planInstall(root, registry, [{ ref: "knowledge/glossary" }], { ...options, force: true })).apply();
    expect(await readFile(join(root, applied!.backup!, "README.md"), "utf8")).toBe("handwritten");
  });

  it("requires approval for scripts and never makes them executable without it", async () => {
    const registry = reader([release(sample("tool/runner", "1.0.0", { files: [file("run.sh", "echo hi\n", true)] }))]);
    const root = await tempDir();
    const blocked = await planInstall(root, registry, [{ ref: "tool/runner" }], options);
    expect(blocked).toMatchObject({ ok: false, resources: [{ missingApprovals: ["scripts"] }] });
    await (await planInstall(root, registry, [{ ref: "tool/runner" }], { ...options, approve: { scripts: true, risky: false } })).apply();
    expect((await stat(join(root, ".map/tools/runner/run.sh"))).mode & 0o111).not.toBe(0);

    // References are code to read, not instructions: installed, but not executable.
    const other = await tempDir();
    await (await planInstall(other, reader([release(sample("reference/demo", "1.0.0", { files: [file("run.sh", "echo hi\n", true)] }))]), [{ ref: "reference/demo" }], options)).apply();
    expect((await stat(join(other, ".map/references/demo/run.sh"))).mode & 0o111).toBe(0);
  });

  it("refuses revoked versions, invalid records, and paths through symlinks", async () => {
    const root = await tempDir();
    const revoked = reader([glossary], { revocations: [{ ref: "knowledge/glossary", version: "1.0.0", reason: "bad", revokedAt: "2026-01-01T00:00:00.000Z" }] });
    await expect(planInstall(root, revoked, [{ ref: "knowledge/glossary" }], options)).rejects.toThrow("has been revoked");
    const forged = reader([glossary], { verifications: [{ ref: "knowledge/glossary", version: "1.0.0" }] });
    expect((await planInstall(root, forged, [{ ref: "knowledge/glossary" }], options)).resources[0]!.reason).toContain("malformed verification record");
    const outside = await tempDir();
    await mkdir(join(root, ".map"));
    await symlink(outside, join(root, ".map/knowledge"));
    expect((await planInstall(root, reader([glossary]), [{ ref: "knowledge/glossary" }], { ...options, force: true })).resources[0]).toMatchObject({ action: "conflict", reason: expect.stringContaining("symlink") });
    expect(await readdir(outside)).toEqual([]);
  });

  it("rejects a tampered lockfile", () => {
    const entry = { version: "1.0.0", integrity: glossary.integrity, registry: "r", dependencies: [], files: ["README.md"], approvals: none };
    const lock = (changes: object, ref = "knowledge/glossary") => () => parseMapLock(JSON.stringify({ lockfileVersion: 1, resources: { [ref]: { ...entry, ...changes } } }));
    expect(lock({})).not.toThrow();
    expect(lock({ files: ["../../.zshrc"] })).toThrow("unsafe or empty file list");
    expect(lock({ version: "latest" })).toThrow("invalid version");
    expect(lock({}, "knowledge/../../x")).toThrow("invalid resource reference");
    expect(() => parseMapLock("{")).toThrow("not valid JSON");
    expect(() => parseMapLock('{"lockfileVersion":2,"resources":{}}')).toThrow("too old");
  });
});
