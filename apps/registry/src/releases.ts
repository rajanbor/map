/**
 * Append-only release files: `<dir>/<type>/<id>/<version>.json` (ADR-0010). A file is
 * written once with an exclusive create. Reading always re-checks the content digest.
 */

import { link, mkdir, open, readFile, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import type { LoadedRelease, Release } from "@missing-ai-patterns/core";
import { isVersion, parseRef, parseRelease } from "@missing-ai-patterns/core";

export class ReleaseStore {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  private path(ref: string, version: string): string {
    const { type, id } = parseRef(ref); // rejects anything that is not a plain reference
    if (!isVersion(version)) throw new Error(`invalid version '${version}'`);
    return join(this.dir, type, ...id.split("/"), `${version}.json`);
  }

  /**
   * Returns true when the release was created, and false when the same content already
   * exists. Throws when the version exists with different content.
   */
  async write(release: Release): Promise<boolean> {
    parseRelease(release);
    const path = this.path(release.ref, release.version);
    await mkdir(dirname(path), { recursive: true });
    const staged = `${path}.${randomBytes(6).toString("hex")}.tmp`;
    const file = await open(staged, "wx", 0o644);
    try {
      await file.writeFile(`${JSON.stringify(release, null, 2)}\n`);
      await file.sync();
    } finally {
      await file.close();
    }
    try {
      // link() fails if the target exists, so a complete file appears at once or not at all.
      await link(staged, path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const existing = await this.read(release.ref, release.version);
      if (existing.release.integrity === release.integrity) return false;
      throw new Error(`${release.ref}@${release.version} is already published with different content; raise the version`);
    } finally {
      await rm(staged, { force: true });
    }
  }

  async read(ref: string, version: string): Promise<LoadedRelease> {
    const loaded = parseRelease(JSON.parse(await readFile(this.path(ref, version), "utf8")));
    if (loaded.release.ref !== ref || loaded.release.version !== version) throw new Error(`release file for ${ref}@${version} contains ${loaded.release.ref}@${loaded.release.version}`);
    return loaded;
  }

  /** Every readable release. Damaged files are reported and left out. */
  async readAll(): Promise<{ releases: LoadedRelease[]; problems: string[] }> {
    const releases: LoadedRelease[] = [];
    const problems: string[] = [];
    const walk = async (segments: string[]): Promise<void> => {
      const entries = await readdir(join(this.dir, ...segments), { withFileTypes: true }).catch(() => []);
      for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (entry.isDirectory()) await walk([...segments, entry.name]);
        else if (entry.isFile() && entry.name.endsWith(".json")) {
          const ref = segments.join("/");
          try {
            releases.push(await this.read(ref, entry.name.slice(0, -".json".length)));
          } catch (error) {
            problems.push(`${ref}/${entry.name}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
    };
    await walk([]);
    return { releases, problems };
  }
}
