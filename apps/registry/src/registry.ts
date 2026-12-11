/**
 * The published registry: release files plus an index derived from them. The index can be
 * rebuilt at any time. Only content that reached a release file can be found, read, or
 * downloaded, and quarantined versions are left out of every result.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { IndexedRelease, LoadedRelease, RegistryReader, Release, Revocation, SearchDocument, SearchProvider, Taxonomy, VerificationRecord } from "@missing-ai-patterns/core";
import { activeCategories, createRegistryReader, createSearch, downloadLinkFile, isWithin, linkPage, patternCatalog, readCurated, resolveCategory, searchDocument, withoutChecks } from "@missing-ai-patterns/core";
import { groupCategories } from "./pages/layout.ts";
import type { Config } from "./config.ts";
import type { Database } from "./db.ts";
import { ReleaseStore } from "./releases.ts";

export interface Listing extends SearchDocument {
  /** False for linked skills whose license does not allow MAP to distribute them. */
  readonly installable: boolean;
  /** Page of a linked skill in its author's repository. */
  readonly home?: string;
  readonly version: string;
  readonly attribution: Release["attribution"];
  readonly origin: Release["origin"];
  readonly deprecated: boolean;
}

export class Registry {
  readonly store: ReleaseStore;
  private readonly config: Config;
  private readonly db: Database;
  private releases: readonly IndexedRelease[] = [];
  private linked: readonly IndexedRelease[] = [];
  private readonly previews = new Map<string, string>();
  private curatedRefs: ReadonlySet<string> = new Set();
  private roadmap = "";
  taxonomy: Taxonomy = { version: 1, categories: [] };
  /** Problems found while loading. Reported by /healthz. */
  problems: readonly string[] = [];
  reader!: RegistryReader;
  /** Categories that contain something, with the number of resources in each. */
  categories: readonly { readonly id: string; readonly name: string; readonly count: number }[] = [];
  /** Resources that can be found and installed. */
  listings: readonly Listing[] = [];
  /** Also includes resources whose every version is revoked, which keep a page with the reason. */
  private all: ReadonlyMap<string, Listing> = new Map();
  private provider!: SearchProvider<Listing>;
  /** Votes that are counted elsewhere. Replaces the votes in the database. */
  private external: ReadonlyMap<string, number> | undefined;
  private readonly executables: ReadonlySet<string> | undefined;

  constructor(config: Config, db: Database, executables?: ReadonlySet<string>) {
    this.config = config;
    this.executables = executables;
    this.db = db;
    this.store = new ReleaseStore(join(config.dataDir, "releases"));
  }

  /** Publish new curated versions from `.map/`, then rebuild the index. Idempotent. */
  async sync(): Promise<{ readonly created: number }> {
    const curated = await readCurated(join(this.config.contentRoot, ".map"), this.executables);
    this.taxonomy = curated.taxonomy;
    this.linked = curated.linked;
    this.curatedRefs = new Set([...curated.releases, ...curated.linked].map((release) => release.ref));
    this.roadmap = await readFile(join(this.config.contentRoot, "library/ROADMAP.md"), "utf8").catch(() => "");
    let created = 0;
    for (const release of curated.releases) if (await this.store.write(release)) created += 1;
    await this.reload();
    return { created };
  }

  /** Re-read every release file. */
  async reload(): Promise<void> {
    const { releases, problems } = await this.store.readAll();
    // Linked skills have no release file: the lock in the repository describes them.
    this.releases = [...releases.map(({ release: { files: _files, ...entry } }) => entry), ...this.linked];
    this.problems = problems;
    this.reindex();
  }

  /** Rebuild the index after votes, flags, or verification changed. */
  reindex(): void {
    const flags = this.db.all("SELECT ref, version, status, reason, at FROM version_flags");
    const quarantined = new Set(flags.filter((row) => row["status"] === "quarantined").map((row) => `${row["ref"]}@${row["version"]}`));
    const revocations = flags.filter((row) => row["status"] === "revoked").map((row): Revocation => ({ ref: String(row["ref"]), version: String(row["version"]), reason: String(row["reason"]), revokedAt: String(row["at"]) }));
    const verifications = this.db.all("SELECT record FROM verifications").map((row) => JSON.parse(String(row["record"])) as VerificationRecord);
    this.reader = createRegistryReader(
      { taxonomy: this.taxonomy, releases: this.releases.filter((entry) => !quarantined.has(`${entry.ref}@${entry.version}`)), revocations, verifications },
      { trustedKeys: this.config.trustedKeys },
    );
    const votes = this.external ?? new Map(this.db.all("SELECT ref, COUNT(*) AS count FROM votes GROUP BY ref").map((row) => [String(row["ref"]), Number(row["count"])]));
    const deprecated = new Set(this.db.all("SELECT ref FROM deprecations").map((row) => String(row["ref"])));
    this.all = new Map(this.reader.refs().map((ref): [string, Listing] => {
      const entry = this.reader.latest(ref)!;
      const document = searchDocument(this.reader, ref, (target) => votes.get(target) ?? 0);
      return [ref, { ...document, version: entry.version, attribution: entry.attribution, origin: entry.origin, installable: entry.link?.installable !== false, ...(entry.link !== undefined ? { home: linkPage(entry.link) } : {}), deprecated: deprecated.has(ref) || entry.manifest.lifecycle.status === "deprecated" }];
    }));
    this.listings = [...this.all.values()].filter((listing) => !this.reader.isRevoked(listing.ref, listing.version));
    this.provider = createSearch(this.listings, this.taxonomy);
    const counts = activeCategories(this.taxonomy)
      .map(({ id, name }) => ({ id, name, count: this.listings.filter((listing) => listing.categories.some((category) => isWithin(resolveCategory(this.taxonomy, category)?.id ?? category, id))).length }))
      .filter(({ count }) => count > 0);
    this.categories = groupCategories(counts, "en");
  }

  /** Cheap when nothing changed. */
  setVotes(votes: ReadonlyMap<string, number>): void {
    if (this.external !== undefined && votes.size === this.external.size && [...votes].every(([ref, count]) => this.external!.get(ref) === count)) return;
    this.external = votes;
    this.reindex();
  }

  get search(): SearchProvider<Listing> {
    return this.provider;
  }

  listing(ref: string): Listing | undefined {
    return this.all.get(ref);
  }

  /** A published version that is neither quarantined nor revoked. */
  async read(ref: string, version: string): Promise<LoadedRelease | undefined> {
    const known = this.reader.versions(ref).some((entry) => entry.version === version);
    return known && !this.isLinked(ref) && !this.reader.isRevoked(ref, version) ? this.store.read(ref, version) : undefined;
  }

  isLinked(ref: string): boolean {
    return this.linked.some((entry) => entry.ref === ref);
  }

  /**
   * The main document of a linked skill, from its author and checked against the digest.
   * Undefined when the license does not allow showing it or GitHub does not answer.
   */
  async preview(entry: IndexedRelease, fetch: typeof globalThis.fetch): Promise<string | undefined> {
    const { link } = entry;
    if (link?.installable !== true) return undefined;
    const known = this.previews.get(entry.integrity);
    if (known !== undefined) return known;
    const file = await downloadLinkFile(link, entry.manifest.entrypoint, { fetch, timeout: 4000 }).catch(() => undefined);
    if (file === undefined) return undefined;
    const text = file.content.toString("utf8");
    if (this.previews.size >= 200) this.previews.delete(this.previews.keys().next().value!);
    this.previews.set(entry.integrity, text);
    return text;
  }

  isCurated(ref: string): boolean {
    return this.curatedRefs.has(ref) || this.releases.some((entry) => entry.ref === ref && entry.origin === "curated");
  }

  /** Includes quarantined versions, which still occupy their version number. */
  allVersions(ref: string): readonly IndexedRelease[] {
    return this.releases.filter((entry) => entry.ref === ref);
  }

  async publish(release: Release): Promise<void> {
    if (this.isCurated(release.ref)) throw new Error(`${release.ref} belongs to the curated registry`);
    await this.store.write(release);
    await this.reload();
  }

  /** The document that `map update --registry <server>/registry.json` downloads. */
  async document(): Promise<Record<string, unknown>> {
    const { index } = this.reader;
    const live = await Promise.all(index.releases.filter((entry) => entry.manifest.type === "pattern" && this.reader.latest(entry.ref) === entry && !this.reader.isRevoked(entry.ref, entry.version)).map(async (entry) => (await this.store.read(entry.ref, entry.version)).release));
    return {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      source: { repository: this.config.baseUrl.origin, version: this.version() },
      categories: this.taxonomy.categories.flatMap((category) => category.patternCategory ?? []),
      patterns: patternCatalog(this.roadmap, this.taxonomy, live),
      // Files are downloaded one release at a time, and checked against these digests.
      releases: index.releases.map(withoutChecks),
      taxonomy: index.taxonomy,
      verifications: index.verifications,
      revocations: index.revocations,
    };
  }

  private version(): string {
    return this.releases.map((entry) => entry.publishedAt).sort().at(-1)?.slice(0, 10) ?? "0";
  }
}
