/** Registry resources from the command line: discovery, install, trust, and publishing. */

import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, Server } from "node:http";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Release } from "@missing-ai-patterns/core";
import { buildResource, completeReview, createRelease, digestIntegrity, generateSigningKey, runChecks, signRecord } from "@missing-ai-patterns/core";
import { runCli } from "../src/cli/runner.ts";
import { InMemoryPatternGraph } from "../src/graph/index.ts";
import { RegistryPatternCatalog, parseRegistry } from "../src/knowledge/index.ts";
import { createDefaultServices } from "../src/services.ts";
import { lineDiff } from "../src/resources/diff.ts";
import { findRef } from "../src/resources/registry.ts";
import { capture } from "./helpers.ts";
import { tempDir } from "./skills-helpers.ts";

const taxonomy = { version: 1 as const, categories: [{ id: "ai", name: "AI" }, { id: "ai/agents", name: "Agents", aliases: ["assistants"] }] };
const key = generateSigningKey();

function release(ref: string, version: string, options: { readonly extra?: string; readonly files?: Record<string, string> } = {}): Release {
  const slash = ref.indexOf("/");
  const type = ref.slice(0, slash);
  const id = ref.slice(slash + 1);
  const files: Record<string, string> = {
    "map.yaml": `description: The ${id} resource\nversion: ${version}\nlicense: MIT\ncategories: [ai/agents]\ntags: [sample]\n${options.extra ?? ""}`,
    "README.md": `# ${id}\n\nVersion ${version}\n`,
    ...(type === "skill" ? { "SKILL.md": `---\nname: ${id}\ndescription: The ${id} skill. Use in tests.\n---\n# ${id}\n` } : {}),
    ...options.files,
  };
  const { resource, errors } = buildResource(type, id, Object.entries(files).map(([path, content]) => ({ path, content: Buffer.from(content), executable: path.endsWith(".sh") })));
  if (resource === undefined) throw new Error(errors.join("; "));
  return createRelease(resource, { publishedAt: "2026-01-01T00:00:00.000Z", origin: "community", attribution: { mode: "anonymous" } });
}

function verified(target: Release) {
  const resource = buildResource(target.manifest.type, target.manifest.id, target.files.map((file) => ({ path: file.path, content: Buffer.from(file.content, file.encoding), executable: false }))).resource!;
  return signRecord({
    schemaVersion: 1, kind: "map.verification-record", ref: target.ref, version: target.version, integrity: target.integrity, policyVersion: "1",
    checks: completeReview(runChecks(resource, { taxonomy, versionsOf: () => [] }), { functionalNotes: "Tried it out.", securityNotes: "Read all files.", acknowledgements: {} }),
    decision: "approved", reviewedAt: "2026-01-02T00:00:00.000Z", reviewer: "rev", registry: "test",
  }, key.privateKeyPem);
}

const environment = { ...process.env };
let server: Server | undefined;
afterEach(async () => {
  process.env = { ...environment };
  server?.close();
  server = undefined;
});

async function project(document: Record<string, unknown>) {
  const root = await tempDir("map-resources-");
  const registry = (extra: Record<string, unknown>) => parseRegistry(JSON.stringify({ schemaVersion: 1, generatedAt: "2026-01-01T00:00:00.000Z", source: { repository: "https://registry.example", version: "1" }, patterns: [], taxonomy, ...extra }));
  let current = registry(document);
  const run = async (...args: string[]) => {
    const reporter = capture();
    const services = createDefaultServices({ catalog: new RegistryPatternCatalog(async () => current), graph: new InMemoryPatternGraph() });
    const code = await runCli(args, { cwd: root, reporter, services });
    const out = reporter.lines.join("\n");
    return { code, out, json: () => JSON.parse(out) };
  };
  await run("init", "--yes");
  return { root, run, publish: (extra: Record<string, unknown>) => void (current = registry(extra)) };
}

async function serve(handler: (request: IncomingMessage, body: string) => { status: number; body: unknown }): Promise<string> {
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => {
      const result = handler(request, body);
      response.writeHead(result.status, { "content-type": "application/json" }).end(JSON.stringify(result.body));
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("discovery", () => {
  it("lists, searches, and shows every resource type", async () => {
    const { run } = await project({ releases: [release("skill/code-review", "1.0.0"), release("skill/code-review", "1.1.0"), release("workflow/ship", "1.0.0")] });
    expect((await run("list")).out).toContain("skill/code-review — Code Review (1.1.0, not verified)");
    expect((await run("list", "--type", "workflows", "--json")).json().map((entry: { ref: string }) => entry.ref)).toEqual(["workflow/ship"]);
    expect((await run("list", "--type", "robots")).code).toBe(1);
    expect((await run("list", "--sort", "popular")).code).toBe(1);
    expect((await run("list", "--category", "assistants", "--json")).json()).toHaveLength(2);
    expect((await run("list", "--installed")).out).toContain("No registry resources are installed");
    expect((await run("search", "code", "reviwe", "--json")).json()[0]).toMatchObject({ ref: "skill/code-review", trust: "unverified", tags: ["sample"] });
    expect((await run("search", "zzzzz")).out).toContain("Nothing matches");
    const shown = await run("show", "code-review");
    expect(shown.out).toContain("version 1.1.0 (all: 1.1.0, 1.0.0)");
    expect(shown.out).toContain("by Anonymous");
    expect((await run("show", "skill/code-review@1.0.0", "--json")).json()).toMatchObject({ version: "1.0.0", manifest: { name: "Code Review" } });
    expect((await run("show", "skill/code-review@9.0.0")).out).toContain("has no version 9.0.0");
  });

  it("reports ambiguous references", () => {
    expect(() => findRef("evaluation/judge", ["evaluation/judge", "pattern/evaluation/judge"])).toThrow("matches several resources");
    expect(findRef("judge", ["evaluation/judge"])).toEqual({ ref: "evaluation/judge" });
    expect(findRef("other", ["evaluation/judge"])).toBeUndefined();
  });
});

describe("install lifecycle", () => {
  it("adds with dependencies, verifies, diffs, updates, and removes", async () => {
    const releases = [release("knowledge/terms", "1.0.0"), release("workflow/ship", "1.0.0", { extra: "dependencies: [knowledge/terms]\n" })];
    const { root, run, publish } = await project({ releases });
    expect((await run("add", "workflow/ship", "--dry-run")).out).toContain("Nothing was written");
    const added = await run("add", "workflow/ship");
    expect(added.code).toBe(0);
    expect(added.out).toContain("knowledge/terms 1.0.0 (dependency)");
    expect((await run("list", "--installed", "--json")).json()).toHaveLength(2);
    expect((await run("validate")).code).toBe(0);
    expect((await run("doctor")).out).toContain("2 installed resource(s) match map.lock");
    expect((await run("verify")).code).toBe(0);
    expect((await run("verify", "--require-verified")).code).toBe(1);

    publish({ releases: [...releases, release("workflow/ship", "1.1.0", { extra: "dependencies: [knowledge/terms]\n" })] });
    const diff = await run("diff", "workflow/ship");
    expect(diff.out).toContain("- Version 1.0.0");
    expect(diff.out).toContain("+ Version 1.1.0");
    expect((await run("update", "--all", "--check")).out).toContain("would update workflow/ship 1.0.0 → 1.1.0");
    expect((await run("update", "ship", "--json")).json().resources[0]).toMatchObject({ action: "update", from: "1.0.0", version: "1.1.0" });

    const readme = join(root, ".map/workflows/ship/README.md");
    await writeFile(readme, "edited");
    expect((await run("verify", "--json")).json().resources.find((entry: { ref: string }) => entry.ref === "workflow/ship").files).toBe("modified");
    const doctor = await run("doctor");
    expect(doctor.code).toBe(1);
    expect(doctor.out).toContain("workflow/ship (modified)");
    expect((await run("remove", "workflow/ship")).code).toBe(1);
    expect((await run("remove", "terms")).out).toContain("is required by workflow/ship");
    expect((await run("remove", "workflow/ship", "--force")).code).toBe(0);
    await expect(readFile(readme)).rejects.toThrow();
    expect((await run("list", "--installed")).out).toContain("No registry resources");
    expect((await run("update", "--all")).out).toContain("No registry resources are installed");
  });

  it("needs a workspace, and suggests close matches", async () => {
    const { root, run } = await project({ releases: [release("skill/code-review", "1.0.0")] });
    expect((await run("add", "skill/code-reviews", "skill/code-review")).out).toContain("Did you mean: skill/code-review");
    await rm(join(root, ".map"), { recursive: true });
    for (const command of [["add", "skill/code-review"], ["remove", "x"], ["verify"], ["diff", "x"], ["publish", "x"]]) expect((await run(...command)).out).toContain("map init");
  });

  it("asks for approval before installing scripts, and lists resources in agent files", async () => {
    const { root, run } = await project({ releases: [release("skill/deploy", "1.0.0", { files: { "scripts/run.sh": "echo hi\n" } })] });
    const blocked = await run("add", "skill/deploy");
    expect(blocked.code).toBe(1);
    expect(blocked.out).toContain("--allow-scripts");
    expect((await run("add", "skill/deploy", "--allow-scripts")).out).toContain("map skills add deploy --source workspace");
    expect((await run("audit")).code).toBe(0);
    expect((await run("audit", "skill/deploy@1.0.0", "--json")).json().resources[0]).toMatchObject({ where: "registry" });

    await run("sync");
    const agents = await readFile(join(root, "CLAUDE.md"), "utf8");
    expect(agents).toContain("- `skill/deploy` (`.map/skills/deploy`): The deploy resource");
    expect(agents).not.toContain("# deploy");
    expect((await run("skills", "add", "deploy", "--source", "workspace", "--agents", "claude", "--allow-scripts")).code).toBe(0);
    expect(await readFile(join(root, ".claude/skills/deploy/SKILL.md"), "utf8")).toContain("name: deploy");
  });
});

describe("trust", () => {
  it("shows verified only for a key the user trusts, and blocks revoked versions", async () => {
    const target = release("workflow/ship", "1.0.0");
    const document = { releases: [target], verifications: [verified(target)] };
    const { run, publish } = await project(document);
    expect((await run("show", "workflow/ship")).out).toContain("not verified: a record exists, but its signing key is not in registry.trustedKeys");
    expect((await run("list", "--verified")).out).toContain("Nothing matches");
    process.env["MAP_TRUSTED_KEYS"] = key.keyId;
    expect((await run("list", "--verified", "--json")).json()).toHaveLength(1);
    await run("add", "workflow/ship");
    expect((await run("verify", "--require-verified")).code).toBe(0);

    publish({ ...document, revocations: [{ ref: target.ref, version: "1.0.0", reason: "Leaks data", revokedAt: "2026-03-01T00:00:00.000Z" }] });
    const verify = await run("verify");
    expect(verify.code).toBe(1);
    expect(verify.out).toContain("revoked 2026-03-01: Leaks data");
    process.env["MAP_TRUSTED_KEYS"] = "nonsense";
    expect((await run("list")).out).toContain("invalid key 'nonsense'");
  });
});

describe("linked skills", () => {
  const commit = "a".repeat(40);
  const files: Record<string, string> = { "SKILL.md": "---\nname: review\ndescription: Reviews code. Use in tests.\n---\n# Review\n", "notes.md": "# Notes\n" };
  const linked = (owner: string, license: string | undefined) => {
    const list = Object.entries(files).map(([path, content]) => ({ path, sha256: createHash("sha256").update(content).digest("hex"), size: content.length }));
    const { files: _files, manifest, ...entry } = release(`skill/${owner}/review`, "2026.3.4", { files });
    const { license: _license, ...rest } = manifest;
    return {
      ...entry, integrity: digestIntegrity(list), origin: "linked", attribution: { mode: "github", name: owner, url: `https://github.com/${owner}` },
      manifest: { ...rest, ...(license !== undefined ? { license } : {}) },
      link: { repository: `https://github.com/${owner}/skills`, commit, path: "skills/review", files: list, installable: license !== undefined, scripts: [], findings: [] },
    };
  };
  afterEach(() => void vi.unstubAllGlobals());

  it("are downloaded from the author at the pinned commit", async () => {
    const { root, run } = await project({ releases: [linked("acme", "MIT"), linked("other", undefined)] });
    expect((await run("add", "acme/review")).out).toContain("the network is turned off");
    delete process.env["MAP_OFFLINE"];
    const requests: string[] = [];
    let served = files;
    vi.stubGlobal("fetch", async (url: string | URL) => {
      requests.push(String(url));
      const content = served[String(url).split("/").at(-1)!];
      return new Response(content ?? "", { status: content === undefined ? 404 : 200 });
    });
    served = { ...files, "notes.md": "# Other\n" };
    expect((await run("add", "acme/review")).out).toContain("does not match the registry");
    await expect(readFile(join(root, ".map/skills/acme/review/SKILL.md"))).rejects.toThrow();
    served = files;
    expect((await run("add", "acme/review")).code).toBe(0);
    expect(new Set(requests)).toEqual(new Set(Object.keys(files).map((name) => `https://raw.githubusercontent.com/acme/skills/${commit}/skills/review/${name}`)));
    expect(await readFile(join(root, ".map/skills/acme/review/SKILL.md"), "utf8")).toBe(files["SKILL.md"]);
    expect((await run("verify")).code).toBe(0);
    const refused = await run("add", "other/review");
    expect(refused.code).toBe(1);
    expect(refused.out).toContain(`https://github.com/other/skills/tree/${commit}/skills/review`);
    // Two authors can use one name, and the short name asks which one is meant.
    expect((await run("show", "review")).out).toContain("matches several resources");
  });
});

describe("registry server", () => {
  it("downloads releases the registry does not embed, and rejects substituted content", async () => {
    const target = release("workflow/ship", "1.0.0");
    const { files: _files, ...entry } = target;
    const { run } = await project({ source: { repository: "https://github.com/acme/map", version: "1" }, releases: [entry] });
    expect((await run("add", "workflow/ship")).out).toContain("no registry server is available");
    let served: unknown = release("workflow/ship", "1.0.0", { files: { "README.md": "# substituted\n" } });
    process.env["MAP_REGISTRY_API"] = await serve(() => ({ status: 200, body: served }));
    expect((await run("add", "workflow/ship")).out).toContain("MAP_OFFLINE is set");
    delete process.env["MAP_OFFLINE"];
    expect((await run("add", "workflow/ship")).out).toContain("does not match the registry index");
    served = target;
    expect((await run("add", "workflow/ship")).code).toBe(0);
    process.env["MAP_REGISTRY_API"] = "http://registry.example";
    expect((await run("diff", "workflow/ship")).out).toContain("must use https");
  });

  it("downloads from the server that the index came from, unless another is set", async () => {
    const target = release("workflow/ship", "1.0.0");
    const { files: _files, ...entry } = target;
    const requests: string[] = [];
    const origin = await serve((request) => {
      requests.push(request.url ?? "");
      return { status: 200, body: target };
    });
    const { run } = await project({ source: { repository: origin, version: "1" }, releases: [entry] });
    delete process.env["MAP_OFFLINE"];
    process.env["MAP_REGISTRY_API"] = "http://registry.example";
    expect((await run("add", "workflow/ship")).out).toContain("must use https");
    expect(requests).toEqual([]);
    delete process.env["MAP_REGISTRY_API"];
    expect((await run("add", "workflow/ship")).code).toBe(0);
    expect(requests).toEqual(["/v1/resources/workflow/ship/versions/1.0.0"]);
  });

  it("publishes only after --yes, and reports rejections", async () => {
    const { root, run } = await project({ releases: [] });
    const dir = join(root, ".map/knowledge/notes");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "README.md"), "# Notes\n");
    await writeFile(join(dir, "map.yaml"), "description: Notes\n");
    expect((await run("publish", "knowledge/notes")).out).toContain("needs a license");
    await writeFile(join(dir, "map.yaml"), "description: Notes\nversion: 1.0.0\nlicense: MIT\ncategories: [ai]\n");

    const received: string[] = [];
    let status = 201;
    const api = await serve((_request, body) => {
      received.push(body);
      return status === 201 ? { status, body: { data: { id: "s1", state: "submitted", statusUrl: "http://x/s" } } } : { status, body: { error: { message: "Invalid", details: ["bad tag"] } } };
    });
    expect((await run("publish", "notes", "--registry-api", api)).out).toContain("Pass --yes to submit");
    expect((await run("publish", "notes", "--yes")).out).toContain("no registry server is configured");
    expect(received).toEqual([]);
    expect((await run("publish", "notes", "--registry-api", api, "--name", "Ada", "--yes")).out).toContain("Submitted for review");
    expect(JSON.parse(received[0]!)).toMatchObject({ type: "knowledge", id: "notes", attribution: { mode: "name", name: "Ada" } });
    status = 422;
    expect((await run("publish", "notes", "--registry-api", api, "--yes")).out).toContain("bad tag");
  });
});

describe("validation", () => {
  it("covers hand-written resources of any type", async () => {
    const { root, run } = await project({ releases: [] });
    await mkdir(join(root, ".map/policies"), { recursive: true });
    await writeFile(join(root, ".map/policies/data.md"), "---\ntype: policy\ndescription: Data rules\ncategories: [nope]\n---\nText\n");
    const ok = await run("validate");
    expect(ok.code).toBe(0);
    expect(ok.out).toContain("unknown category 'nope'");
    await writeFile(join(root, ".map/policies/data.md"), "---\ntype: policy\ndescription: Data rules\nverified: true\n---\nText\n");
    const bad = await run("validate");
    expect(bad.code).toBe(1);
    expect(bad.out).toContain("'verified' cannot be declared by an author");
    expect((await run("audit")).code).toBe(1);
  });

  it("keeps long unchanged runs out of diffs", () => {
    const lines = Array.from({ length: 30 }, (_, index) => `line ${index}`);
    const diff = lineDiff(["a", ...lines, "z"].join("\n"), ["b", ...lines, "y"].join("\n"));
    expect(diff).toContain("  …");
    expect(diff.filter((line) => line.startsWith("+"))).toEqual(["+ b", "+ y"]);
    expect(lineDiff("x\n".repeat(4000), "")[0]).toContain("too large to show");
  });
});
