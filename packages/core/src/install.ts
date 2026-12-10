/**
 * Installs registry resources into `.map/`. Planning is separate from writing: nothing is
 * written unless every resource in the request resolves, verifies, and has no conflict.
 * Scripts are never executed, and stay non-executable unless the user approved them.
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AuditReport } from "./audit.ts";
import { auditResource } from "./checks.ts";
import type { DiskStatus } from "./installer.ts";
import { assertInsideProject, diskStatus, removeSkillFiles, writeSkillDir } from "./installer.ts";
import type { LockedResource, MapLock } from "./lock.ts";
import { EMPTY_MAP_LOCK, MAP_LOCK, parseMapLock, serializeMapLock } from "./lock.ts";
import { parseRef } from "./ref.ts";
import type { RegistryReader } from "./registry-index.ts";
import type { LoadedRelease } from "./release.ts";
import type { ResourceFile } from "./resource.ts";
import { resolveDependencies } from "./resolve.ts";
import { typeInfo } from "./types.ts";
import type { Trust } from "./verification.ts";

export interface Approvals {
  readonly scripts: boolean;
  readonly risky: boolean;
}

export interface PlannedResource {
  readonly ref: string;
  readonly version: string;
  readonly from?: string;
  readonly action: "install" | "update" | "unchanged" | "conflict";
  readonly reason?: string;
  readonly path: string;
  readonly direct: boolean;
  readonly trust: Trust;
  readonly audit: AuditReport;
  /** Approvals the user has not given yet. A plan with any cannot be applied. */
  readonly missingApprovals: ReadonlyArray<keyof Approvals>;
}

interface Step extends PlannedResource {
  readonly loaded: LoadedRelease;
  readonly disk: DiskStatus;
  readonly entry: LockedResource;
}

export interface InstallPlan {
  readonly resources: readonly PlannedResource[];
  readonly ok: boolean;
  apply(): Promise<readonly AppliedResource[]>;
}

export interface AppliedResource extends PlannedResource {
  readonly backup?: string;
}

export interface PlanOptions {
  readonly approve: Approvals;
  /** Replace edited or unowned directories; the old directory is kept as a backup. */
  readonly force: boolean;
  /** Resources to move to their newest allowed version instead of the locked one. */
  readonly update?: ReadonlySet<string>;
  readonly registryName: string;
}

export function resourcePath(ref: string): string {
  const { type, id } = parseRef(ref);
  return `.map/${typeInfo(type)!.dir}/${id}`;
}

export async function readMapLock(root: string): Promise<MapLock> {
  let text: string;
  try {
    text = await readFile(join(root, ".map", MAP_LOCK), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return EMPTY_MAP_LOCK;
    throw error;
  }
  return parseMapLock(text);
}

async function writeMapLock(root: string, lock: MapLock): Promise<void> {
  await assertInsideProject(root, `.map/${MAP_LOCK}`);
  await mkdir(join(root, ".map"), { recursive: true });
  const path = join(root, ".map", MAP_LOCK);
  const staged = `${path}.map-stage-${process.pid}`;
  await writeFile(staged, serializeMapLock(lock));
  await rename(staged, path);
}

/** Plan adding `requests` (canonical ref plus range) to what is already installed. */
export async function planInstall(root: string, reader: RegistryReader, requests: ReadonlyArray<{ readonly ref: string; readonly range?: string }>, options: PlanOptions): Promise<InstallPlan> {
  const lock = await readMapLock(root);
  const requested = new Map<string, string>();
  for (const [ref, entry] of Object.entries(lock.resources)) if (entry.requested !== undefined) requested.set(ref, entry.requested);
  for (const { ref, range } of requests) requested.set(ref, range ?? (options.update?.has(ref) === true ? requested.get(ref) : undefined) ?? "*");

  const preferred = new Map(Object.entries(lock.resources).filter(([ref]) => options.update?.has(ref) !== true).map(([ref, entry]) => [ref, entry.version]));
  const loaded = new Map<string, LoadedRelease>();
  const load = async (ref: string, version: string) => {
    const key = `${ref}@${version}`;
    const release = loaded.get(key) ?? (await reader.load(ref, version));
    loaded.set(key, release);
    return release;
  };
  const resolved = await resolveDependencies(
    [...requested].map(([ref, range]) => ({ ref, range, from: "you" })),
    {
      versions: (ref) => reader.versions(ref).map((entry) => entry.version),
      isRevoked: reader.isRevoked,
      dependencies: async (ref, version) => {
        const locked = lock.resources[ref];
        // An installed resource that left the registry must not block unrelated installs.
        if (locked?.version === version && !reader.versions(ref).some((entry) => entry.version === version)) return locked.dependencies.map((dependency) => ({ ref: dependency, range: "*" }));
        return (await load(ref, version)).resource.manifest.dependencies;
      },
    },
    preferred,
  );

  const touched = new Set(requests.map(({ ref }) => ref));
  const steps: Step[] = [];
  for (const item of resolved) {
    const locked = lock.resources[item.ref];
    if (locked?.version === item.version && !touched.has(item.ref)) continue;
    const release = await load(item.ref, item.version);
    steps.push(await planOne(root, reader, release, locked, requested.get(item.ref), options));
  }
  const ok = steps.every((step) => step.action !== "conflict" && step.missingApprovals.length === 0);
  return {
    resources: steps,
    ok,
    async apply() {
      if (!ok) throw new Error("the install plan has conflicts or missing approvals");
      const resources: Record<string, LockedResource> = { ...lock.resources };
      const applied: AppliedResource[] = [];
      try {
        for (const step of steps) {
          const backup = step.action === "unchanged" ? undefined : await writeStep(root, step);
          resources[step.ref] = step.entry;
          applied.push({ ...step, ...(backup !== undefined ? { backup } : {}) });
        }
      } finally {
        // Record what was written even if a later step failed, so it stays owned.
        await writeMapLock(root, { lockfileVersion: 1, resources });
      }
      return applied;
    },
  };
}

async function planOne(root: string, reader: RegistryReader, release: LoadedRelease, locked: LockedResource | undefined, requested: string | undefined, options: PlanOptions): Promise<Step> {
  const { resource } = release;
  const { ref, manifest, integrity } = resource;
  const path = resourcePath(ref);
  const audit = auditResource(resource);
  const trust = reader.trust({ ref, version: manifest.version, integrity });
  const kept = locked?.integrity === integrity ? locked.approvals : { scripts: false, risky: false };
  const approvals: Approvals = {
    scripts: audit.approvals.includes("scripts") && (options.approve.scripts || kept.scripts),
    risky: audit.approvals.includes("risky") && (options.approve.risky || kept.risky),
  };
  // Documentation that quotes an attack is expected in patterns and knowledge. Approval is
  // required where agents follow the content as instructions.
  const missingApprovals = typeInfo(manifest.type)!.instructs ? audit.approvals.filter((approval) => !approvals[approval]) : [];
  const disk = await diskStatus(root, path, locked);

  let action: PlannedResource["action"] = locked === undefined ? "install" : "update";
  let reason: string | undefined;
  const { state } = disk;
  if (trust.status === "revoked" || trust.status === "invalid") [action, reason] = ["conflict", `refusing to install: ${trust.reason}`];
  else if (audit.blocked) [action, reason] = ["conflict", "the content failed file safety checks"];
  else if (state.kind === "unsafe") [action, reason] = ["conflict", state.reason];
  else if ((state.kind === "modified" || state.kind === "unowned") && !options.force) {
    [action, reason] = ["conflict", state.kind === "modified" ? "files changed since installation (--force replaces them and keeps a backup)" : "the directory exists and was not installed by MAP (--force replaces it and keeps a backup)"];
  } else if (state.kind === "clean" && locked?.integrity === integrity) action = "unchanged";

  return {
    ref,
    version: manifest.version,
    ...(locked !== undefined ? { from: locked.version } : {}),
    action,
    ...(reason !== undefined ? { reason } : {}),
    path,
    direct: requested !== undefined,
    trust,
    audit,
    missingApprovals,
    loaded: release,
    disk,
    entry: {
      version: manifest.version,
      integrity,
      registry: options.registryName,
      ...(requested !== undefined ? { requested } : {}),
      dependencies: manifest.dependencies.map((dependency) => dependency.ref),
      files: resource.files.map((file) => file.path),
      approvals,
    },
  };
}

async function writeStep(root: string, step: Step): Promise<string | undefined> {
  const files = step.loaded.resource.files.map((file) => ({ ...file, executable: file.executable && step.entry.approvals.scripts }));
  const replaced = step.disk.state.kind === "modified" || step.disk.state.kind === "unowned";
  const { backup } = await writeSkillDir(root, step.path, files, {
    backupExisting: replaced,
    // Keep notes the user added, unless the new version ships a file with that name.
    keepExtra: step.disk.state.kind === "clean" ? step.disk.extra.filter((path) => !files.some((file) => file.path === path)) : [],
  });
  return backup;
}

export interface RemoveResult {
  readonly ref: string;
  readonly status: "removed" | "conflict" | "not-installed";
  readonly message: string;
  /** Files left in place because MAP did not install them. */
  readonly kept: readonly string[];
}

/** Remove resources and any dependencies nothing else needs. */
export async function removeResources(root: string, refs: readonly string[], options: { readonly force: boolean }): Promise<RemoveResult[]> {
  const lock = await readMapLock(root);
  const results: RemoveResult[] = [];
  const resources: Record<string, LockedResource> = { ...lock.resources };
  for (const ref of refs) {
    const entry = resources[ref];
    if (entry === undefined) {
      results.push({ ref, status: "not-installed", message: `${ref} is not recorded in ${MAP_LOCK}`, kept: [] });
      continue;
    }
    const dependents = Object.entries(resources).filter(([other, value]) => !refs.includes(other) && value.dependencies.includes(ref)).map(([other]) => other);
    if (dependents.length > 0) {
      results.push({ ref, status: "conflict", message: `${ref} is required by ${dependents.join(", ")}`, kept: [] });
      continue;
    }
    const before = resources[ref]!;
    delete resources[ref];
    const outcome = await removeOne(root, ref, before, options.force);
    if (outcome.status === "conflict") resources[ref] = before;
    results.push(outcome);
  }
  // Remove dependencies that were only installed for what is now gone.
  for (;;) {
    const needed = new Set(Object.values(resources).flatMap((entry) => entry.dependencies));
    const orphan = Object.entries(resources).find(([ref, entry]) => entry.requested === undefined && !needed.has(ref) && !results.some((result) => result.ref === ref));
    if (orphan === undefined) break;
    const [ref, entry] = orphan;
    const outcome = await removeOne(root, ref, entry, options.force);
    results.push(outcome);
    if (outcome.status === "removed") delete resources[ref];
  }
  if (results.some((result) => result.status === "removed")) await writeMapLock(root, { lockfileVersion: 1, resources });
  return results;
}

async function removeOne(root: string, ref: string, entry: LockedResource, force: boolean): Promise<RemoveResult> {
  const path = resourcePath(ref);
  const { state } = await diskStatus(root, path, entry);
  if (state.kind === "unsafe") return { ref, status: "conflict", message: state.reason, kept: [] };
  if (state.kind === "modified" && !force) return { ref, status: "conflict", message: `${path} changed since installation (--force removes it anyway)`, kept: [] };
  const kept = state.kind === "missing" ? [] : await removeSkillFiles(root, path, entry.files);
  return { ref, status: "removed", message: `removed ${path}`, kept };
}

export interface FileChange {
  readonly path: string;
  readonly status: "added" | "removed" | "changed";
  readonly before?: string;
  readonly after?: string;
}

/** Compare file sets. Text content is included so callers can render a line diff. */
export function diffFiles(before: readonly ResourceFile[], after: readonly ResourceFile[]): FileChange[] {
  const text = (file: ResourceFile | undefined) => (file === undefined || file.content.includes(0) ? undefined : file.content.toString("utf8"));
  const paths = [...new Set([...before, ...after].map((file) => file.path))].sort();
  return paths.flatMap((path): FileChange[] => {
    const left = before.find((file) => file.path === path);
    const right = after.find((file) => file.path === path);
    if (left !== undefined && right !== undefined && left.content.equals(right.content)) return [];
    const leftText = text(left);
    const rightText = text(right);
    return [{ path, status: left === undefined ? "added" : right === undefined ? "removed" : "changed", ...(leftText !== undefined ? { before: leftText } : {}), ...(rightText !== undefined ? { after: rightText } : {}) }];
  });
}

/** The installed files MAP owns, as they are on disk now. Missing files are left out. */
export async function readInstalled(root: string, ref: string, entry: LockedResource): Promise<ResourceFile[]> {
  const path = resourcePath(ref);
  await assertInsideProject(root, path);
  const files: ResourceFile[] = [];
  for (const file of entry.files) {
    await assertInsideProject(root, `${path}/${file}`);
    try {
      files.push({ path: file, content: await readFile(join(root, path, file)), executable: false });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return files;
}
