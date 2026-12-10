/**
 * Linked skills (ADR-0015): skills that stay in their author's public GitHub repository.
 *
 * `.map/links/*.yaml` says which skills belong to the registry. `.map/links.lock.json` pins
 * each one to a commit and to a SHA-256 digest of every file. Content is never copied into
 * this repository: clients download it from the author and check every digest.
 *
 * Only `lockLinks` needs the GitHub API. Reading the links and the lock works offline.
 */

import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import linkSchema from "../../../library/schemas/link.schema.json" with { type: "json" };
import { isSafeRelativePath } from "./audit.ts";
import type { CheckResult } from "./checks.ts";
import { KNOWN_LICENSES, auditResource, runChecks } from "./checks.ts";
import { COMMIT_SHA } from "./git.ts";
import { INTEGRITY, digestIntegrity } from "./integrity.ts";
import { isRecord, validateJson } from "./json-schema.ts";
import type { IndexedRelease } from "./registry-index.ts";
import type { LoadedRelease } from "./release.ts";
import { encodeFile } from "./release.ts";
import type { Manifest, Resource, ResourceFile } from "./resource.ts";
import { SPEC_VERSION, buildResource } from "./resource.ts";
import { isResourceId } from "./ref.ts";
import { compareVersions } from "./semver.ts";
import { parseSkillMetadata } from "./skill-metadata.ts";
import type { Taxonomy } from "./taxonomy.ts";
import { resolveCategory } from "./taxonomy.ts";
import { parseYaml } from "./yaml.ts";

export const LINKS_DIR = "links";
export const LINKS_LOCK = "links.lock.json";
/** Every file is one download, so linked skills are smaller than local ones may be. */
export const LINK_LIMITS = { files: 200, bytes: 8 * 1024 * 1024 } as const;

const REPOSITORY = /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/;

/** One skill, as a contributor describes it. */
export interface LinkRequest {
  readonly repository: string;
  readonly path: string;
  readonly category: string;
  readonly tags: readonly string[];
  readonly name?: string;
}

export interface LinkFile {
  readonly path: string;
  readonly sha256: string;
  readonly size: number;
  readonly executable?: true;
}

export interface LinkFinding {
  readonly message: string;
  readonly file: string;
  readonly line?: number;
}

/** Where a linked release comes from, and what the registry found in it. */
export interface Link {
  readonly repository: string;
  readonly commit: string;
  readonly path: string;
  readonly files: readonly LinkFile[];
  /** False when the license does not allow redistribution. Such a skill is only listed. */
  readonly installable: boolean;
  readonly scripts: readonly string[];
  readonly findings: readonly LinkFinding[];
  /** Left out of `registry.json`, because clients check the files they download. */
  readonly checks?: readonly CheckResult[];
}

/** A pinned version. Categories and tags stay in the link file, so editing them is enough. */
export interface LockedVersion extends Omit<Link, "repository" | "path"> {
  readonly version: string;
  /** Date of the author's last change to the skill. */
  readonly publishedAt: string;
  readonly integrity: string;
  readonly title: string;
  readonly description: string;
  readonly license?: string;
  readonly compatibility?: string;
}

export interface LockedLink {
  readonly repository: string;
  readonly path: string;
  /** Canonical reference: `skill/<owner>/<name>`. */
  readonly ref: string;
  /** Newest first. */
  readonly versions: readonly LockedVersion[];
}

export interface LinksLock {
  readonly lockfileVersion: 1;
  readonly links: readonly LockedLink[];
}

const keyOf = (link: { readonly repository: string; readonly path: string }): string => `${link.repository.toLowerCase()}#${link.path}`;

function repositoryParts(repository: string): { readonly owner: string; readonly repo: string } {
  const match = REPOSITORY.exec(repository);
  if (match === null || [".", ".."].includes(match[2]!)) throw new Error(`'${repository}' is not a GitHub repository URL such as https://github.com/owner/repo`);
  return { owner: match[1]!, repo: match[2]! };
}

const encodePath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The address of one file at the pinned commit. Only GitHub is ever contacted. */
function rawUrl(link: Pick<Link, "repository" | "commit" | "path">, file: string): string {
  const { owner, repo } = repositoryParts(link.repository);
  if (!COMMIT_SHA.test(link.commit)) throw new Error(`malformed commit '${link.commit}'`);
  const path = link.path === "." ? file : `${link.path}/${file}`;
  if (!isSafeRelativePath(path)) throw new Error(`unsafe file path ${JSON.stringify(path)}`);
  return `https://raw.githubusercontent.com/${owner}/${repo}/${link.commit}/${encodePath(path)}`;
}

/** The page of a linked skill, or of one of its files, on GitHub. */
export function linkPage(link: Pick<Link, "repository" | "commit" | "path">, file?: string): string {
  const path = [link.path === "." ? "" : link.path, file ?? ""].filter((part) => part !== "").join("/");
  return `${link.repository}/${file === undefined ? "tree" : "blob"}/${link.commit}${path === "" ? "" : `/${encodePath(path)}`}`;
}

// --- reading the workspace -----------------------------------------------------------

export function parseLinkFile(text: string, where: string): LinkRequest[] {
  const data = parseYaml(text);
  const errors = validateJson(data, linkSchema);
  if (errors.length > 0) throw new Error(errors.map((error) => `${where}: ${error}`).join("\n"));
  const { repository, skills } = data as unknown as { repository: string; skills: { path: string; category: string; tags?: string[]; name?: string }[] };
  repositoryParts(repository);
  return skills.map(({ path, category, tags, name }) => {
    if (path !== "." && !isSafeRelativePath(path)) throw new Error(`${where}: '${path}' is not a directory path inside the repository`);
    return { repository, path, category, tags: tags ?? [], ...(name !== undefined ? { name } : {}) };
  });
}

/** Every link in the workspace, sorted. Throws when a file is invalid or a skill is listed twice. */
export async function readLinks(mapDir: string, taxonomy: Taxonomy): Promise<LinkRequest[]> {
  const dir = join(mapDir, LINKS_DIR);
  const names = await readdir(dir).catch(() => []);
  const links: LinkRequest[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const name of names.filter((entry) => /\.ya?ml$/.test(entry)).sort()) {
    const where = `${LINKS_DIR}/${name}`;
    try {
      for (const link of parseLinkFile(await readFile(join(dir, name), "utf8"), where)) {
        if (resolveCategory(taxonomy, link.category) === undefined) errors.push(`${where}: unknown category '${link.category}'`);
        if (seen.has(keyOf(link))) errors.push(`${where}: ${link.repository} ${link.path} is listed more than once`);
        seen.add(keyOf(link));
        links.push(link);
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return links;
}

export async function readLinksLock(mapDir: string): Promise<LinksLock> {
  const text = await readFile(join(mapDir, LINKS_LOCK), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (text === undefined) return { lockfileVersion: 1, links: [] };
  const data: unknown = JSON.parse(text);
  if (!isRecord(data) || data["lockfileVersion"] !== 1 || !Array.isArray(data["links"])) throw new Error(`${LINKS_LOCK} is not a version 1 lock`);
  const lock = data as unknown as LinksLock;
  for (const { ref, repository, path, versions } of lock.links) {
    for (const version of versions) assertLink({ ...version, repository, path }, version.integrity, `${LINKS_LOCK}: ${ref}@${version.version}`);
  }
  return lock;
}

/** One line for each file and check, so that a change is easy to review. */
export function serializeLinksLock(lock: LinksLock): string {
  const lines: string[] = [];
  const short = (key: string, value: unknown) => (["files", "checks", "findings"].includes(key) && Array.isArray(value) ? value.map((item) => `@${lines.push(JSON.stringify(item)) - 1}@`) : value);
  const text = JSON.stringify({ lockfileVersion: 1, links: [...lock.links].sort((a, b) => (a.ref < b.ref ? -1 : 1)) }, short, 2);
  return `${text.replace(/"@(\d+)@"/g, (_, index: string) => lines[Number(index)]!)}\n`;
}

/** The entry as `registry.json` has it. */
export function withoutChecks(entry: IndexedRelease): IndexedRelease {
  if (entry.link === undefined) return entry;
  const { checks: _checks, ...link } = entry.link;
  return { ...entry, link };
}

/** Throws unless the link can be downloaded safely and its file list matches the digest. */
export function assertLink(link: unknown, integrity: string, where: string): asserts link is Link {
  const fail = (message: string): never => {
    throw new Error(`${where}: ${message}`);
  };
  if (!isRecord(link) || typeof link["repository"] !== "string" || typeof link["path"] !== "string" || typeof link["commit"] !== "string") return fail("malformed link");
  if (!COMMIT_SHA.test(link["commit"])) fail("malformed commit");
  repositoryParts(link["repository"]);
  if (link["path"] !== "." && !isSafeRelativePath(link["path"])) fail("unsafe path");
  const files: unknown = link["files"];
  if (!Array.isArray(files) || files.length === 0 || files.length > LINK_LIMITS.files) return fail("malformed file list");
  for (const file of files as unknown[]) {
    if (!isRecord(file) || typeof file["path"] !== "string" || !isSafeRelativePath(file["path"]) || typeof file["sha256"] !== "string" || !/^[0-9a-f]{64}$/.test(file["sha256"]) || !Number.isSafeInteger(file["size"])) fail("malformed file entry");
  }
  const list = files as LinkFile[];
  if (new Set(list.map((file) => file.path)).size !== list.length) fail("a file is listed twice");
  if (list.reduce((sum, file) => sum + file.size, 0) > LINK_LIMITS.bytes) fail("the files are too large");
  if (!INTEGRITY.test(integrity) || digestIntegrity(list) !== integrity) fail("the file list does not match the integrity digest");
}

/** Registry entries for every link that is pinned, and the links that still have to be. */
export async function readLinked(mapDir: string, taxonomy: Taxonomy): Promise<{ readonly releases: IndexedRelease[]; readonly pending: LinkRequest[] }> {
  const links = await readLinks(mapDir, taxonomy);
  const locked = new Map((await readLinksLock(mapDir)).links.map((entry) => [keyOf(entry), entry]));
  const releases: IndexedRelease[] = [];
  const pending: LinkRequest[] = [];
  const owners = new Map<string, string>();
  for (const request of links) {
    const entry = locked.get(keyOf(request));
    if (entry === undefined) {
      pending.push(request);
      continue;
    }
    const other = owners.get(entry.ref);
    if (other !== undefined) throw new Error(`${entry.ref} is defined by ${other} and ${request.path}; list only one of them`);
    owners.set(entry.ref, request.path);
    for (const version of entry.versions) releases.push(toRelease(entry, version, request));
  }
  return { releases, pending };
}

function toRelease(entry: LockedLink, version: LockedVersion, request: LinkRequest): IndexedRelease {
  const { owner } = repositoryParts(entry.repository);
  const { version: number, publishedAt, integrity, title, description, license, compatibility, ...rest } = version;
  const manifest: Manifest = {
    specVersion: SPEC_VERSION,
    type: "skill",
    id: entry.ref.slice("skill/".length),
    name: request.name ?? title,
    description,
    version: number,
    author: { type: "github", name: owner, url: `https://github.com/${owner}` },
    ...(license !== undefined ? { license } : {}),
    categories: [request.category],
    tags: request.tags,
    aliases: [],
    dependencies: [],
    ...(compatibility !== undefined ? { compatibility } : {}),
    source: entry.repository,
    related: [],
    updated: publishedAt.slice(0, 10),
    lifecycle: { status: "active" },
    entrypoint: "SKILL.md",
    spec: {},
  };
  return {
    schemaVersion: 1,
    kind: "map.release",
    ref: entry.ref,
    version: number,
    integrity,
    publishedAt,
    origin: "linked",
    attribution: { mode: "github", name: owner, url: `https://github.com/${owner}` },
    manifest,
    link: { repository: entry.repository, path: entry.path, ...rest },
  };
}

// --- downloading ---------------------------------------------------------------------

export interface DownloadOptions {
  readonly fetch: typeof globalThis.fetch;
  readonly timeout?: number;
}

async function download(url: string, limit: number, options: DownloadOptions): Promise<Buffer> {
  const response = await options.fetch(url, { redirect: "error", signal: AbortSignal.timeout(options.timeout ?? 30_000) });
  if (!response.ok) throw new Error(response.status === 404 ? "the author removed the repository or made it private" : `GitHub returned HTTP ${response.status}`);
  // The header describes the compressed body, which can be a little larger for tiny files.
  if (Number(response.headers.get("content-length") ?? 0) > limit + 1024) throw new Error("the file is larger than expected");
  const content = Buffer.from(await response.arrayBuffer());
  if (content.length > limit) throw new Error("the file is larger than expected");
  return content;
}

/** Download one file from the author and check it against its digest. */
export async function downloadLinkFile(link: Link, path: string, options: DownloadOptions): Promise<ResourceFile> {
  const file = link.files.find((candidate) => candidate.path === path);
  if (file === undefined) throw new Error(`'${path}' is not part of this skill`);
  const content = await download(rawUrl(link, path), file.size, options).catch((error: unknown) => {
    throw new Error(`could not download ${path} from ${link.repository}: ${error instanceof Error ? error.message : String(error)}`);
  });
  if (createHash("sha256").update(content).digest("hex") !== file.sha256) throw new Error(`${path} from ${link.repository} does not match the registry`);
  return { path, content, executable: file.executable === true };
}

/** Download every file of a linked release and rebuild it, exactly as a stored release is. */
export async function loadLinked(entry: IndexedRelease, options: DownloadOptions): Promise<LoadedRelease> {
  const where = `${entry.ref}@${entry.version}`;
  const { link } = entry;
  assertLink(link, entry.integrity, where);
  if (!link.installable) throw new Error(`${where} cannot be installed, because ${entry.manifest.license === undefined ? "the author states no license" : "its license does not allow MAP to distribute it"}. Get it from the author: ${linkPage(link)}`);
  const files = await inBatches(link.files, 8, (file) => downloadLinkFile(link, file.path, options));
  const { resource, errors } = buildResource(entry.manifest.type, entry.manifest.id, files);
  if (resource === undefined) throw new Error(`${where}: ${errors[0] ?? "invalid content"}`);
  if (resource.integrity !== entry.integrity) throw new Error(`${where}: content does not match its integrity digest`);
  // Authors of linked skills do not declare registry metadata, so the registry's applies.
  return { release: { ...entry, files: files.map(encodeFile) }, resource: { ...resource, manifest: entry.manifest } };
}

async function inBatches<T, R>(items: readonly T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += size) results.push(...(await Promise.all(items.slice(start, start + size).map(run))));
  return results;
}

// --- pinning -------------------------------------------------------------------------

export interface LockOptions extends DownloadOptions {
  readonly token?: string;
  readonly taxonomy: Taxonomy;
  /** Download and check skills again even when the author changed nothing. */
  readonly rescan?: boolean;
}

export interface LockOutcome {
  readonly request: LinkRequest;
  readonly status: "added" | "updated" | "unchanged" | "failed";
  readonly entry?: LockedLink;
  readonly message?: string;
}

/**
 * Pin every link to the author's current version. A skill that cannot be read keeps its
 * earlier versions, so a repository that is briefly unavailable does not empty the registry.
 */
export async function lockLinks(links: readonly LinkRequest[], previous: LinksLock, options: LockOptions): Promise<{ readonly lock: LinksLock; readonly outcomes: LockOutcome[] }> {
  const known = new Map(previous.links.map((entry) => [keyOf(entry), entry]));
  const licenses = new Map<string, Promise<string | undefined>>();
  const outcomes = await inBatches(links, 4, async (request): Promise<LockOutcome> => {
    const before = known.get(keyOf(request));
    try {
      return await lockOne(request, before, licenses, options);
    } catch (error) {
      return { request, status: "failed", ...(before !== undefined ? { entry: before } : {}), message: error instanceof Error ? error.message : String(error) };
    }
  });
  return { lock: { lockfileVersion: 1, links: outcomes.flatMap((outcome) => outcome.entry ?? []) }, outcomes };
}

async function lockOne(request: LinkRequest, before: LockedLink | undefined, licenses: Map<string, Promise<string | undefined>>, options: LockOptions): Promise<LockOutcome> {
  const { repository, path } = request;
  const { owner, repo } = repositoryParts(repository);
  const commits = await api(`${owner}/${repo}/commits?per_page=1${path === "." ? "" : `&path=${encodeURIComponent(path)}`}`, options);
  const latest: unknown = Array.isArray(commits) ? commits[0] : undefined;
  const commit = isRecord(latest) ? latest["sha"] : undefined;
  const date = isRecord(latest) && isRecord(latest["commit"]) && isRecord(latest["commit"]["committer"]) ? latest["commit"]["committer"]["date"] : undefined;
  if (typeof commit !== "string" || !COMMIT_SHA.test(commit) || typeof date !== "string" || Number.isNaN(Date.parse(date))) throw new Error("the directory was not found in the repository");
  const newest = before?.versions[0];
  if (newest?.commit === commit && options.rescan !== true) return { request, status: "unchanged", entry: before! };

  const files = await downloadTree(request, commit, options);
  const skill = files.find((file) => file.path === "SKILL.md");
  if (skill === undefined) throw new Error("the directory has no SKILL.md");
  const declared = /^name:\s*["']?([^"'\r\n]+?)["']?\s*$/m.exec(skill.content.toString("utf8"))?.[1] ?? "";
  const { metadata, errors } = parseSkillMetadata(skill.content.toString("utf8"), declared);
  if (metadata === undefined) throw new Error(`SKILL.md: ${errors.join("; ")}`);
  const id = `${owner.toLowerCase()}/${metadata.name}`;
  if (!isResourceId(id)) throw new Error(`'${id}' cannot be a resource id`);
  const built = buildResource("skill", id, files);
  if (built.resource === undefined) throw new Error(built.errors.join("; "));

  const license = await licenseOf(files, metadata.license, () => {
    const key = `${owner}/${repo}`;
    licenses.set(key, licenses.get(key) ?? repositoryLicense(key, options));
    return licenses.get(key)!;
  });
  const { manifest, integrity } = built.resource;
  const same = newest?.integrity === integrity;
  const version = same ? newest.version : nextVersion(date, newest?.version);
  const complete: Manifest = { ...withoutLicense(manifest), version, ...(license !== undefined ? { license } : {}), categories: [request.category] };
  const resource: Resource = { ...built.resource, manifest: complete };
  const audit = auditResource(resource);
  if (audit.blocked) throw new Error(`file safety: ${audit.findings.filter((finding) => finding.severity === "block").map((finding) => `${finding.file} ${finding.message}`).join("; ")}`);
  const locked: LockedVersion = {
    version,
    publishedAt: same ? newest.publishedAt : new Date(date).toISOString(),
    integrity,
    commit: same ? newest.commit : commit,
    title: manifest.name,
    description: manifest.description,
    ...(license !== undefined ? { license } : {}),
    ...(manifest.compatibility !== undefined ? { compatibility: manifest.compatibility } : {}),
    installable: license !== undefined && KNOWN_LICENSES.has(license),
    files: resource.files.map((file) => ({ path: file.path, sha256: createHash("sha256").update(file.content).digest("hex"), size: file.content.length, ...(file.executable ? { executable: true as const } : {}) })),
    scripts: audit.capabilities.scripts,
    findings: audit.findings.filter((finding) => finding.severity === "high" || finding.severity === "medium").slice(0, 20).map(({ message, file, line }) => ({ message, file, ...(line !== undefined ? { line } : {}) })),
    checks: runChecks(resource, { taxonomy: options.taxonomy, versionsOf: () => [] }),
  };
  const ref = `skill/${id}`;
  const history = before?.ref === ref ? before.versions : [];
  const versions = same ? [locked, ...history.slice(1)] : [locked, ...history];
  return { request, status: same ? "unchanged" : before === undefined ? "added" : "updated", entry: { repository, path, ref, versions } };
}

const withoutLicense = ({ license: _license, ...manifest }: Manifest): Manifest => manifest;

/** The date of the author's change, as a version: 2026.11.10. Always above the previous one. */
export function nextVersion(date: string, previous: string | undefined): string {
  const day = new Date(date);
  const version = `${day.getUTCFullYear()}.${day.getUTCMonth() + 1}.${day.getUTCDate()}`;
  if (previous === undefined || compareVersions(version, previous) > 0) return version;
  const [year, month, patch] = previous.split(".").map(Number);
  return `${year}.${month}.${patch! + 1}`;
}

async function downloadTree(request: LinkRequest, commit: string, options: LockOptions): Promise<ResourceFile[]> {
  const { owner, repo } = repositoryParts(request.repository);
  const tree = await api(`${owner}/${repo}/git/trees/${encodeURIComponent(request.path === "." ? commit : `${commit}:${request.path}`)}?recursive=1`, options);
  if (!isRecord(tree) || !Array.isArray(tree["tree"]) || tree["truncated"] === true) throw new Error("the directory could not be listed");
  const entries = (tree["tree"] as { path: string; mode: string; type: string; size?: number }[]).filter((entry) => entry.type !== "tree");
  if (entries.length > LINK_LIMITS.files) throw new Error(`the directory has ${entries.length} files; the limit is ${LINK_LIMITS.files}`);
  if (entries.reduce((sum, entry) => sum + (entry.size ?? 0), 0) > LINK_LIMITS.bytes) throw new Error(`the directory is larger than ${LINK_LIMITS.bytes / 1024 / 1024} MB`);
  return inBatches(entries, 8, async (entry) => {
    if (entry.type !== "blob" || !["100644", "100755"].includes(entry.mode)) throw new Error(`'${entry.path}' is a symbolic link or submodule, which skills cannot contain`);
    const content = await download(rawUrl({ repository: request.repository, commit, path: request.path }, entry.path), entry.size ?? 0, options);
    return { path: entry.path, content, executable: entry.mode === "100755" };
  });
}

async function api(route: string, options: LockOptions): Promise<unknown> {
  const response = await options.fetch(`https://api.github.com/repos/${route}`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "map-registry", ...(options.token !== undefined ? { authorization: `Bearer ${options.token}` } : {}) },
    redirect: "error",
    signal: AbortSignal.timeout(options.timeout ?? 30_000),
  });
  if (response.status === 404 || response.status === 409) throw new Error("the repository or path was not found, or the repository is private");
  if (response.status === 403 || response.status === 429) throw new Error("the GitHub request limit is used up; set GITHUB_TOKEN or try again later");
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
  return response.json();
}

// --- licenses ------------------------------------------------------------------------

const LICENSE_FILE = /^(?:licen[cs]e|copying)(?:[.-][\w.-]+)?$/i;
/** Names that authors write instead of the SPDX identifier. */
const LICENSE_NAMES: Readonly<Record<string, string>> = { "mit license": "MIT", "the mit license": "MIT", "apache 2.0": "Apache-2.0", "apache license 2.0": "Apache-2.0", "apache license, version 2.0": "Apache-2.0", "apache2": "Apache-2.0", "cc0": "CC0-1.0" };

/**
 * Recognizes the standard texts. Anything else needs a person, so it stays unknown. A text
 * that is longer than the standard one may add conditions, so it is not recognized either.
 */
export function detectLicense(text: string): string | undefined {
  const flat = text.replace(/\s+/g, " ");
  if (/Permission is hereby granted, free of charge, to any person obtaining a copy/i.test(flat) && /The above copyright notice and this permission notice shall be included/i.test(flat) && flat.length < 1600) return "MIT";
  if (/Apache License,? Version 2\.0, January 2004/i.test(flat) && /Grant of Copyright License/i.test(flat) && flat.length < 12_000) return "Apache-2.0";
  if (/GNU General Public License as published by the Free Software Foundation; either version 2 of the License, or \(at your option\) any later version/i.test(flat)) return "GPL-2.0-or-later";
  return undefined;
}

/**
 * The most specific statement wins: a license file inside the skill, then SKILL.md, then the
 * repository. A statement that is not a known license is kept as text and is never replaced
 * by a wider license, because the author made an exception on purpose.
 */
async function licenseOf(files: readonly ResourceFile[], declared: string | undefined, ofRepository: () => Promise<string | undefined>): Promise<string | undefined> {
  const file = files.find((candidate) => LICENSE_FILE.test(candidate.path));
  if (file !== undefined) return detectLicense(file.content.toString("utf8")) ?? (declared !== undefined && KNOWN_LICENSES.has(declared) ? declared : "LicenseRef-Custom");
  if (declared !== undefined && declared.trim() !== "") {
    const name = declared.trim();
    if (KNOWN_LICENSES.has(name)) return name;
    const alias = LICENSE_NAMES[name.toLowerCase()];
    return alias ?? "LicenseRef-Custom";
  }
  return ofRepository();
}

async function repositoryLicense(repository: string, options: LockOptions): Promise<string | undefined> {
  const response = await api(`${repository}/license`, options).catch((error: unknown) => {
    if (error instanceof Error && error.message.includes("not found")) return undefined;
    throw error;
  });
  const license = isRecord(response) && isRecord(response["license"]) ? response["license"]["spdx_id"] : undefined;
  if (typeof license !== "string") return undefined;
  if (license === "NOASSERTION") return detectLicense(Buffer.from(String((response as Record<string, unknown>)["content"] ?? ""), "base64").toString("utf8")) ?? "LicenseRef-Custom";
  // GitHub does not say whether later versions are allowed, so the narrower one is used.
  return /^(?:A|L)?GPL-\d\.\d$/.test(license) ? `${license}-only` : license;
}
