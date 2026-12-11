/** Finds resources in a `.map/` directory. Symlinks are reported, never followed. */

import { lstat, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { LIMITS } from "./audit.ts";
import type { BuildResult, ResourceFile } from "./resource.ts";
import { MANIFEST_FILE, PATTERN_FILE, buildResource } from "./resource.ts";
import type { ResourceTypeInfo } from "./types.ts";
import { RESOURCE_TYPES } from "./types.ts";

export interface WorkspaceResource extends BuildResult {
  readonly ref: string;
  readonly type: string;
  readonly id: string;
  /** Path relative to `.map/`, e.g. "patterns/retrieval/chunking". */
  readonly path: string;
}

const IGNORED = new Set(["node_modules", "__pycache__", ".git", ".DS_Store"]);

/**
 * Every resource in the workspace, valid or not, sorted by reference. Pass `executables`,
 * paths relative to `.map/`, where the file system does not keep the executable bit.
 */
export async function discoverResources(mapDir: string, executables?: ReadonlySet<string>): Promise<WorkspaceResource[]> {
  const found: WorkspaceResource[] = [];
  for (const info of RESOURCE_TYPES) {
    for (const dir of [info.dir, ...info.alsoReads]) await walk(mapDir, dir, info, [], found, executables);
  }
  const counts = new Map<string, number>();
  for (const entry of found) counts.set(entry.ref, (counts.get(entry.ref) ?? 0) + 1);
  return found
    .map((entry) => (counts.get(entry.ref)! > 1 ? { ...entry, errors: [...entry.errors, `'${entry.ref}' is defined more than once`] } : entry))
    .sort((a, b) => a.ref.localeCompare(b.ref) || a.path.localeCompare(b.path));
}

async function walk(mapDir: string, base: string, info: ResourceTypeInfo, segments: string[], out: WorkspaceResource[], executables?: ReadonlySet<string>): Promise<void> {
  const rel = [base, ...segments].join("/");
  let entries;
  try {
    entries = await readdir(join(mapDir, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (entry.name.startsWith(".") || entry.name.startsWith("_") || entry.name.includes(".map-") || IGNORED.has(entry.name)) continue;
    const path = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      const id = [...segments, entry.name].join("/");
      const names = await readdir(join(mapDir, path));
      if (await isResourceDir(join(mapDir, path), names, info)) {
        out.push({ ref: `${info.type}/${id}`, type: info.type, id, path, ...(await readResourceDir(join(mapDir, path), info.type, id, executables && ((file) => executables.has(`${path}/${file}`)))) });
      } else if (segments.length === 0) await walk(mapDir, base, info, [entry.name], out, executables);
    } else if (entry.isFile() && entry.name.endsWith(".md") && entry.name !== "README.md") {
      // A single Markdown file is a resource only when its frontmatter says so; other
      // Markdown in these directories is ordinary project documentation.
      const content = await readFile(join(mapDir, path));
      const type = declaredType(content.toString("utf8"));
      if (type === undefined) continue;
      const id = [...segments, entry.name.slice(0, -".md".length)].join("/");
      out.push({ ref: `${info.type}/${id}`, type: info.type, id, path, ...buildResource(info.type, id, [{ path: entry.name, content, executable: false }]) });
    }
  }
}

async function isResourceDir(dir: string, names: readonly string[], info: ResourceTypeInfo): Promise<boolean> {
  if (names.includes(MANIFEST_FILE) || (info.type === "pattern" && names.includes(PATTERN_FILE))) return true;
  if (info.type === "skill") return names.includes("SKILL.md");
  if (!names.includes(info.entrypoint)) return false;
  return declaredType(await readFile(join(dir, info.entrypoint), "utf8")) !== undefined;
}

function declaredType(text: string): string | undefined {
  const fence = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  return fence === null ? undefined : /^type:\s*["']?([a-z][a-z0-9-]*)/m.exec(fence[1]!)?.[1];
}

/** Read and build one resource directory. */
export async function readResourceDir(dir: string, type: string, id: string, isExecutable?: (path: string) => boolean): Promise<BuildResult> {
  const files: ResourceFile[] = [];
  const problems: string[] = [];
  let total = 0;
  const visit = async (current: string, prefix: string): Promise<void> => {
    for (const entry of (await readdir(current, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (IGNORED.has(entry.name)) continue;
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const absolute = join(current, entry.name);
      if (entry.isSymbolicLink()) problems.push(`${path} is a symbolic link; resources must contain regular files`);
      else if (entry.isDirectory()) await visit(absolute, path);
      else if (!entry.isFile()) problems.push(`${path} is not a regular file`);
      else {
        const stat = await lstat(absolute);
        total += stat.size;
        if (stat.size > LIMITS.maxFileSize) problems.push(`${path} is larger than ${LIMITS.maxFileSize} bytes`);
        else if (total > LIMITS.maxTotalSize || files.length >= LIMITS.maxFiles) {
          problems.push(`the resource exceeds ${LIMITS.maxFiles} files or ${LIMITS.maxTotalSize} bytes`);
          return;
        } else files.push({ path, content: await readFile(absolute), executable: isExecutable?.(path) ?? (stat.mode & 0o111) !== 0 });
      }
    }
  };
  await visit(dir, "");
  if (problems.length > 0) return { errors: problems, warnings: [] };
  return buildResource(type, id, files);
}
