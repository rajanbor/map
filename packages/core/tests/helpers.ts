import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import type { RegistryIndex, Release, Resource, ResourceFile } from "../src/index.ts";
import { buildResource, createRelease, validateTaxonomy } from "../src/index.ts";

export const taxonomy = validateTaxonomy({
  version: 1,
  categories: [
    { id: "engineering", name: "Engineering" },
    { id: "engineering/frontend", name: "Frontend", aliases: ["ui"] },
    { id: "ai", name: "AI" },
    { id: "ai/retrieval", name: "Retrieval", patternCategory: "retrieval" },
    { id: "web", name: "Web", replacedBy: "engineering/frontend" },
  ],
  synonyms: [{ terms: ["rag", "retrieval augmented generation"] }],
});

export const file = (path: string, content: string, executable = false): ResourceFile => ({ path, content: Buffer.from(content), executable });

export function build(type: string, id: string, files: readonly ResourceFile[]): Resource {
  const { resource, errors } = buildResource(type, id, files);
  if (resource === undefined || errors.length > 0) throw new Error(errors.join("; "));
  return resource;
}

/** A publishable resource with optional manifest lines and extra files. */
export function sample(ref: string, version = "1.0.0", options: { manifest?: string; body?: string; files?: ResourceFile[] } = {}): Resource {
  const slash = ref.indexOf("/");
  const manifest = `type: ${ref.slice(0, slash)}\ndescription: Sample ${ref}\nversion: ${version}\nlicense: MIT\ncategories: [ai]\n${options.manifest ?? ""}`;
  return build(ref.slice(0, slash), ref.slice(slash + 1), [file("map.yaml", manifest), file("README.md", options.body ?? `# ${ref} ${version}\n`), ...(options.files ?? [])]);
}

export const release = (resource: Resource, publishedAt = "2026-01-01T00:00:00.000Z"): Release =>
  createRelease(resource, { publishedAt, origin: "curated", attribution: { mode: "project", name: "Test" } });

export const index = (releases: readonly Release[], rest: Partial<RegistryIndex> = {}): RegistryIndex => ({ taxonomy, releases, verifications: [], revocations: [], ...rest });

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

export async function tempDir(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "map-core-"));
  temporary.push(path);
  return path;
}

/** Git without the developer's identity, signing, or system configuration. */
export function gitIn(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=MAP Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env["PATH"], HOME: process.env["HOME"], GIT_CONFIG_NOSYSTEM: "1" },
  });
}

export function skillMd(name: string, description = `Does ${name} things. Use when testing.`, extra = ""): string {
  return `---\nname: ${name}\ndescription: >-\n  ${description}\n${extra}metadata:\n  version: 0.1.0\n  category: test\n---\n\n# ${name}\n\n## Goal\n\nTest.\n`;
}
