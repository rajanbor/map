/**
 * `.map/map.lock`: resources installed from a registry, pinned to a version and a content
 * digest. Output is deterministic and holds no timestamps, so it changes only when the
 * installed set changes. Agent Skills projected into agent directories from Git are
 * tracked separately in `skills.lock.json`.
 */

import { isSafeRelativePath } from "./audit.ts";
import { INTEGRITY } from "./integrity.ts";
import { isRecord } from "./json-schema.ts";
import { parseRef } from "./ref.ts";
import { isRange, isVersion } from "./semver.ts";

export const MAP_LOCK = "map.lock";

export interface LockedResource {
  readonly version: string;
  readonly integrity: string;
  /** Registry the release came from. */
  readonly registry: string;
  /** Range the user asked for. Absent for resources installed only as dependencies. */
  readonly requested?: string;
  readonly dependencies: readonly string[];
  readonly files: readonly string[];
  readonly approvals: { readonly scripts: boolean; readonly risky: boolean };
}

export interface MapLock {
  readonly lockfileVersion: 1;
  readonly resources: Readonly<Record<string, LockedResource>>;
}

export const EMPTY_MAP_LOCK: MapLock = { lockfileVersion: 1, resources: {} };

export function parseMapLock(json: string): MapLock {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(`${MAP_LOCK} is not valid JSON`);
  }
  if (!isRecord(data) || data["lockfileVersion"] !== 1 || !isRecord(data["resources"])) throw new Error(`${MAP_LOCK}: expected lockfileVersion 1 with resources; this CLI may be too old`);
  for (const [ref, entry] of Object.entries(data["resources"])) {
    const fail = (message: string): never => {
      throw new Error(`${MAP_LOCK}: ${ref} ${message}`);
    };
    parseRef(ref);
    if (!isRecord(entry)) return fail("must be an object");
    if (typeof entry["version"] !== "string" || !isVersion(entry["version"])) fail("has an invalid version");
    if (typeof entry["integrity"] !== "string" || !INTEGRITY.test(entry["integrity"])) fail("has an invalid integrity digest");
    if (typeof entry["registry"] !== "string") fail("has no registry");
    if (entry["requested"] !== undefined && (typeof entry["requested"] !== "string" || !isRange(entry["requested"]))) fail("has an invalid requested range");
    const { dependencies, files, approvals } = entry;
    if (!Array.isArray(dependencies)) return fail("has no dependencies list");
    for (const dependency of dependencies as unknown[]) parseRef(String(dependency));
    if (!Array.isArray(files) || files.length === 0 || !files.every((file) => typeof file === "string" && isSafeRelativePath(file))) fail("has an unsafe or empty file list");
    if (!isRecord(approvals) || typeof approvals["scripts"] !== "boolean" || typeof approvals["risky"] !== "boolean") fail("must have boolean scripts and risky approvals");
  }
  return data as unknown as MapLock;
}

export function serializeMapLock(lock: MapLock): string {
  const resources = Object.fromEntries(
    Object.entries(lock.resources).sort(([a], [b]) => (a < b ? -1 : 1)).map(([ref, entry]) => [ref, {
      version: entry.version,
      integrity: entry.integrity,
      registry: entry.registry,
      ...(entry.requested !== undefined ? { requested: entry.requested } : {}),
      dependencies: [...entry.dependencies].sort(),
      files: [...entry.files].sort(),
      approvals: entry.approvals,
    }]),
  );
  return `${JSON.stringify({ lockfileVersion: 1, resources }, null, 2)}\n`;
}
