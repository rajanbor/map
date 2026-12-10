/**
 * The resource part of `registry.json` (ADR-0010): every published version, the taxonomy,
 * verification records, and revocations. These fields extend registry schema version 1;
 * tools that only know `patterns` ignore them.
 */

import { INTEGRITY } from "./integrity.ts";
import { isRecord } from "./json-schema.ts";
import type { Link } from "./links.ts";
import { assertLink, loadLinked } from "./links.ts";
import { parseRef } from "./ref.ts";
import type { LoadedRelease, Release } from "./release.ts";
import { parseRelease } from "./release.ts";
import type { SearchDocument } from "./search.ts";
import { compareVersions, isPrerelease, isVersion } from "./semver.ts";
import type { Taxonomy } from "./taxonomy.ts";
import { validateTaxonomy } from "./taxonomy.ts";
import type { Revocation, Trust } from "./verification.ts";
import { evaluateTrust } from "./verification.ts";

/** A release without its files. A static registry embeds files; a server leaves them out. */
export type IndexedRelease = Omit<Release, "files"> & { readonly files?: Release["files"]; readonly link?: Link };

export interface RegistryIndex {
  readonly taxonomy: Taxonomy;
  readonly releases: readonly IndexedRelease[];
  readonly verifications: readonly unknown[];
  readonly revocations: readonly Revocation[];
}

const EMPTY: RegistryIndex = { taxonomy: { version: 1, categories: [] }, releases: [], verifications: [], revocations: [] };

/** Read the resource fields of a registry document. Registries that predate them are empty. */
export function parseRegistryIndex(document: unknown): RegistryIndex {
  if (!isRecord(document) || document["releases"] === undefined) return EMPTY;
  const releases = document["releases"];
  if (!Array.isArray(releases)) throw new Error("registry: releases must be an array");
  const seen = new Set<string>();
  for (const entry of releases as unknown[]) {
    if (!isRecord(entry) || typeof entry["ref"] !== "string" || typeof entry["version"] !== "string" || typeof entry["integrity"] !== "string" || !isRecord(entry["manifest"])) {
      throw new Error("registry: a release is missing ref, version, integrity, or manifest");
    }
    parseRef(entry["ref"]);
    const key = `${entry["ref"]}@${entry["version"]}`;
    if (!isVersion(entry["version"])) throw new Error(`registry: ${key} has an invalid version`);
    if (!INTEGRITY.test(entry["integrity"])) throw new Error(`registry: ${key} has an invalid integrity digest`);
    if (entry["link"] !== undefined) assertLink(entry["link"], entry["integrity"], `registry: ${key}`);
    if (seen.has(key)) throw new Error(`registry: ${key} is listed more than once`);
    seen.add(key);
  }
  const revocations = document["revocations"] ?? [];
  if (!Array.isArray(revocations) || !revocations.every((entry) => isRecord(entry) && ["ref", "version", "reason", "revokedAt"].every((key) => typeof entry[key] === "string"))) {
    // Ignoring a malformed revocation list could hide a revoked version.
    throw new Error("registry: revocations are malformed");
  }
  const verifications = document["verifications"] ?? [];
  if (!Array.isArray(verifications)) throw new Error("registry: verifications must be an array");
  return {
    taxonomy: validateTaxonomy(document["taxonomy"]),
    releases: releases as unknown as IndexedRelease[],
    verifications,
    revocations: revocations as unknown as Revocation[],
  };
}

export interface RegistryReader {
  readonly index: RegistryIndex;
  /** Versions of a resource, newest first. */
  versions(ref: string): readonly IndexedRelease[];
  /** The version shown by default: newest stable that is not revoked, else newest. */
  latest(ref: string): IndexedRelease | undefined;
  refs(): readonly string[];
  isRevoked(ref: string, version: string): boolean;
  trust(entry: Pick<IndexedRelease, "ref" | "version" | "integrity">): Trust;
  /** Load and fully re-validate one version's content. */
  load(ref: string, version: string): Promise<LoadedRelease>;
}

export function createRegistryReader(
  index: RegistryIndex,
  options: { readonly trustedKeys?: readonly string[]; readonly fetchRelease?: (ref: string, version: string) => Promise<unknown>; /** Used for linked skills, which are downloaded from their author. */ readonly fetch?: typeof globalThis.fetch } = {},
): RegistryReader {
  const byRef = new Map<string, IndexedRelease[]>();
  for (const entry of index.releases) byRef.set(entry.ref, [...(byRef.get(entry.ref) ?? []), entry]);
  for (const entries of byRef.values()) entries.sort((a, b) => compareVersions(b.version, a.version));

  const reader: RegistryReader = {
    index,
    versions: (ref) => byRef.get(ref) ?? [],
    latest(ref) {
      const live = reader.versions(ref).filter((entry) => !reader.isRevoked(ref, entry.version));
      return live.find((entry) => !isPrerelease(entry.version)) ?? live[0] ?? reader.versions(ref)[0];
    },
    refs: () => [...byRef.keys()].sort(),
    isRevoked: (ref, version) => index.revocations.some((entry) => entry.ref === ref && entry.version === version),
    trust: (entry) => evaluateTrust({ ref: entry.ref, version: entry.version, integrity: entry.integrity, records: index.verifications, revocations: index.revocations, trustedKeys: options.trustedKeys ?? [] }),
    async load(ref, version) {
      const entry = reader.versions(ref).find((candidate) => candidate.version === version);
      if (entry === undefined) throw new Error(`${ref}@${version} is not in the registry`);
      if (entry.link !== undefined) {
        if (options.fetch === undefined) throw new Error(`${ref}@${version} must be downloaded from ${entry.link.repository}, but the network is turned off`);
        return loadLinked(entry, { fetch: options.fetch });
      }
      let data: unknown = entry;
      if (entry.files === undefined) {
        if (options.fetchRelease === undefined) throw new Error(`${ref}@${version} must be downloaded, and no registry server is available`);
        data = await options.fetchRelease(ref, version);
      }
      const loaded = parseRelease(data);
      // The index is what trust was evaluated against, so the content must match it.
      if (loaded.release.ref !== ref || loaded.release.version !== version || loaded.release.integrity !== entry.integrity) throw new Error(`${ref}@${version}: downloaded content does not match the registry index`);
      return loaded;
    },
  };
  return reader;
}

/** Search documents for the default version of every resource that can be installed. */
export function searchDocuments(reader: RegistryReader, votes: (ref: string) => number = () => 0): SearchDocument[] {
  return reader.refs().filter((ref) => !reader.isRevoked(ref, reader.latest(ref)!.version)).map((ref) => searchDocument(reader, ref, votes));
}

export function searchDocument(reader: RegistryReader, ref: string, votes: (ref: string) => number = () => 0): SearchDocument {
  const entry = reader.latest(ref);
  if (entry === undefined) throw new Error(`${ref} is not in the registry`);
  const { manifest } = entry;
  const dates = reader.versions(ref).map((version) => version.publishedAt).sort();
  return {
    ref,
    type: manifest.type,
    name: manifest.name,
    description: manifest.description,
    categories: manifest.categories,
    tags: manifest.tags,
    aliases: manifest.aliases,
    verified: reader.trust(entry).status === "verified",
    votes: votes(ref),
    createdAt: dates[0]!,
    updatedAt: dates.at(-1)!,
  };
}
