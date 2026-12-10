/**
 * Releases: immutable, self-contained versions of a resource (ADR-0010).
 *
 * The manifest stored in a release is for consumers that only read JSON. `parseRelease`
 * never trusts it: it rebuilds the manifest from the files and checks the digest, so an
 * edited release is rejected.
 */

import { INTEGRITY } from "./integrity.ts";
import { isRecord } from "./json-schema.ts";
import type { Manifest, Resource, ResourceFile } from "./resource.ts";
import { buildResource, publicationErrors } from "./resource.ts";
import { parseRef } from "./ref.ts";

/** Who the registry says contributed the release. Set by the registry, not the author. */
export interface Attribution {
  readonly mode: "project" | "anonymous" | "name" | "github";
  readonly name?: string;
  readonly url?: string;
}

export interface ReleaseFile {
  readonly path: string;
  readonly encoding: "utf8" | "base64";
  readonly content: string;
  readonly executable?: true;
}

export interface Release {
  readonly schemaVersion: 1;
  readonly kind: "map.release";
  readonly ref: string;
  readonly version: string;
  readonly integrity: string;
  readonly publishedAt: string;
  /** "linked" releases stay with their author and have no files here (see links.ts). */
  readonly origin: "curated" | "community" | "linked";
  readonly attribution: Attribution;
  readonly manifest: Manifest;
  readonly files: readonly ReleaseFile[];
}

export interface LoadedRelease {
  readonly release: Release;
  readonly resource: Resource;
}

export function encodeFile(file: ResourceFile): ReleaseFile {
  const text = file.content.toString("utf8");
  const isText = !file.content.includes(0) && Buffer.from(text, "utf8").equals(file.content);
  return {
    path: file.path,
    encoding: isText ? "utf8" : "base64",
    content: isText ? text : file.content.toString("base64"),
    ...(file.executable ? { executable: true as const } : {}),
  };
}

export function decodeFile(file: ReleaseFile): ResourceFile {
  return { path: file.path, content: Buffer.from(file.content, file.encoding), executable: file.executable === true };
}

export function createRelease(
  resource: Resource,
  options: { readonly publishedAt: string; readonly origin: Release["origin"]; readonly attribution: Attribution },
): Release {
  const problems = publicationErrors(resource.manifest);
  if (problems.length > 0) throw new Error(`${resource.ref}: ${problems.join("; ")}`);
  return {
    schemaVersion: 1,
    kind: "map.release",
    ref: resource.ref,
    version: resource.manifest.version,
    integrity: resource.integrity,
    publishedAt: options.publishedAt,
    origin: options.origin,
    attribution: options.attribution,
    manifest: resource.manifest,
    files: resource.files.map(encodeFile),
  };
}

export function parseRelease(data: unknown): LoadedRelease {
  if (!isRecord(data) || data["schemaVersion"] !== 1 || data["kind"] !== "map.release") throw new Error("not a MAP release (schemaVersion 1)");
  const { ref, version, integrity, publishedAt, origin, attribution, files } = data;
  if (typeof ref !== "string" || typeof version !== "string" || typeof integrity !== "string" || typeof publishedAt !== "string") throw new Error("release is missing ref, version, integrity, or publishedAt");
  const where = `${ref}@${version}`;
  const { type, id } = parseRef(ref);
  if (!INTEGRITY.test(integrity)) throw new Error(`${where}: malformed integrity`);
  if (origin !== "curated" && origin !== "community") throw new Error(`${where}: unknown origin`);
  if (!isRecord(attribution) || !["project", "anonymous", "name", "github"].includes(String(attribution["mode"]))) throw new Error(`${where}: malformed attribution`);
  if (!Array.isArray(files) || files.length === 0) throw new Error(`${where}: release has no files`);
  const decoded = files.map((file: unknown) => {
    if (!isRecord(file) || typeof file["path"] !== "string" || typeof file["content"] !== "string" || (file["encoding"] !== "utf8" && file["encoding"] !== "base64")) {
      throw new Error(`${where}: malformed file entry`);
    }
    return decodeFile(file as unknown as ReleaseFile);
  });
  const built = buildResource(type, id, decoded);
  if (built.resource === undefined) throw new Error(`${where}: ${built.errors[0] ?? "invalid content"}`);
  if (built.resource.integrity !== integrity) throw new Error(`${where}: content does not match its integrity digest`);
  if (built.resource.manifest.version !== version) throw new Error(`${where}: manifest declares version ${built.resource.manifest.version}`);
  return {
    resource: built.resource,
    release: { ...(data as unknown as Release), manifest: built.resource.manifest },
  };
}
