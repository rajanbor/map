/**
 * Reads a directory from a public GitHub repository. Only two fixed hosts are contacted,
 * redirects are refused, and sizes are checked before anything is downloaded, so a
 * submitted URL cannot reach other systems or exhaust memory.
 */

import type { ResourceFile } from "@missing-ai-patterns/core";
import { isSafeRelativePath } from "@missing-ai-patterns/core";
import { HttpError } from "./http.ts";

export interface RepositoryLocation {
  readonly owner: string;
  readonly repo: string;
  readonly ref?: string;
  readonly path: string;
}

export const IMPORT_LIMITS = { files: 100, bytes: 512 * 1024 } as const;

const bad = (message: string) => new HttpError(422, "invalid_repository", message);

/** Accepts https://github.com/<owner>/<repo>, optionally with /tree/<ref>/<path>. */
export function parseRepositoryUrl(text: string): RepositoryLocation {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/(?:tree|blob)\/([A-Za-z0-9._-]{1,100})(?:\/([^?#]*))?)?\/?$/.exec(text.trim());
  if (match === null) throw bad("Enter a GitHub URL such as https://github.com/owner/repo/tree/main/path. Branch names that contain a slash are not supported.");
  let path: string;
  try {
    path = decodeURIComponent(match[4] ?? "").replace(/\/+$/, "").replace(/(?:^|\/)(?:SKILL\.md|map\.yaml|pattern\.yaml)$/, "");
  } catch {
    throw bad("The path in the URL is not valid");
  }
  if (path !== "" && !isSafeRelativePath(path)) throw bad("The path in the URL is not valid");
  if ([".", ".."].includes(match[2]!)) throw bad("The repository name is not valid");
  return { owner: match[1]!, repo: match[2]!, ...(match[3] !== undefined ? { ref: match[3] } : {}), path };
}

export async function importRepository(location: RepositoryLocation, options: { readonly fetch: typeof globalThis.fetch; readonly token?: string }): Promise<{ readonly files: ResourceFile[]; readonly commit: string }> {
  const { owner, repo, path } = location;
  const api = async (route: string): Promise<Record<string, unknown>> => {
    const response = await options.fetch(`https://api.github.com/repos/${owner}/${repo}/${route}`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "map-registry", ...(options.token !== undefined ? { authorization: `Bearer ${options.token}` } : {}) },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    }).catch(() => undefined);
    if (response === undefined) throw new HttpError(502, "repository_unavailable", "GitHub could not be reached. Try again later.");
    if (response.status === 404 || response.status === 422) throw bad("The repository, branch, or path was not found, or the repository is private");
    if (!response.ok) throw new HttpError(502, "repository_unavailable", `GitHub returned HTTP ${response.status}. Try again later.`);
    return (await response.json()) as Record<string, unknown>;
  };
  const commit = (await api(`commits/${encodeURIComponent(location.ref ?? "HEAD")}`))["sha"];
  if (typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) throw bad("The branch or tag was not found");
  const tree = await api(`git/trees/${commit}?recursive=1`);
  if (tree["truncated"] === true) throw bad("The repository has too many files to import. Upload the files instead.");

  const prefix = path === "" ? "" : `${path}/`;
  const entries = (Array.isArray(tree["tree"]) ? (tree["tree"] as Array<{ path: string; mode: string; type: string; size?: number }>) : []).filter((entry) => entry.type !== "tree" && entry.path.startsWith(prefix));
  if (entries.length === 0) throw bad(`No files were found at '${path === "" ? "/" : path}'`);
  if (entries.length > IMPORT_LIMITS.files) throw bad(`The directory has ${entries.length} files; the limit is ${IMPORT_LIMITS.files}. Link to the resource's own directory.`);
  if (entries.reduce((sum, entry) => sum + (entry.size ?? 0), 0) > IMPORT_LIMITS.bytes) throw bad(`The directory is larger than ${IMPORT_LIMITS.bytes / 1024} KB`);

  const files: ResourceFile[] = [];
  let total = 0;
  for (const entry of entries) {
    const relative = entry.path.slice(prefix.length);
    if (entry.type !== "blob" || !["100644", "100755"].includes(entry.mode)) throw bad(`'${relative}' is a symbolic link or submodule, which resources cannot contain`);
    if (!isSafeRelativePath(relative)) throw bad(`'${relative}' is not a safe file path`);
    const url = `https://raw.githubusercontent.com/${owner}/${repo}/${commit}/${entry.path.split("/").map(encodeURIComponent).join("/")}`;
    const response = await options.fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
    if (response?.ok !== true) throw new HttpError(502, "repository_unavailable", `'${relative}' could not be downloaded`);
    const content = Buffer.from(await response.arrayBuffer());
    total += content.length;
    if (total > IMPORT_LIMITS.bytes) throw bad(`The directory is larger than ${IMPORT_LIMITS.bytes / 1024} KB`);
    files.push({ path: relative, content, executable: entry.mode === "100755" });
  }
  return { files, commit };
}
