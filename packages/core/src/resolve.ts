/**
 * Dependency resolution. One version of each resource is selected: the highest stable
 * version that satisfies every range. An already locked version is kept while it still
 * fits. Revoked versions are never newly selected.
 */

import { isPrerelease, satisfies, compareVersions } from "./semver.ts";
import type { Dependency } from "./resource.ts";

export interface Requirement extends Dependency {
  /** Who asked: a reference, or "you" for a direct request. */
  readonly from: string;
}

export interface ResolveSource {
  readonly versions: (ref: string) => readonly string[];
  readonly isRevoked: (ref: string, version: string) => boolean;
  readonly dependencies: (ref: string, version: string) => Promise<readonly Dependency[]>;
}

export interface Resolved {
  readonly ref: string;
  readonly version: string;
  readonly dependencies: readonly string[];
}

export class ResolutionError extends Error {}

const MAX_RESOURCES = 200;

export async function resolveDependencies(
  roots: readonly Requirement[],
  source: ResolveSource,
  preferred: ReadonlyMap<string, string> = new Map(),
): Promise<Resolved[]> {
  let requirements: readonly Requirement[] = roots;
  let previous = "";
  // Selecting a version can change which dependencies apply, so repeat until stable.
  for (let round = 0; round < 50; round += 1) {
    const selected = new Map<string, string>();
    for (const { ref } of requirements) {
      if (!selected.has(ref)) selected.set(ref, select(ref, requirements.filter((entry) => entry.ref === ref), source, preferred.get(ref)));
    }
    if (selected.size > MAX_RESOURCES) throw new ResolutionError(`more than ${MAX_RESOURCES} resources would be installed`);

    const next: Requirement[] = [...roots];
    const result: Resolved[] = [];
    const queue = roots.map((root) => root.ref);
    const visited = new Set<string>();
    while (queue.length > 0) {
      const ref = queue.shift()!;
      const version = selected.get(ref);
      if (visited.has(ref)) continue;
      visited.add(ref);
      if (version === undefined) continue; // found this round; selected in the next one
      const dependencies = await source.dependencies(ref, version);
      result.push({ ref, version, dependencies: dependencies.map((dependency) => dependency.ref).sort() });
      for (const dependency of dependencies) {
        next.push({ ...dependency, from: `${ref}@${version}` });
        queue.push(dependency.ref);
      }
    }
    const state = JSON.stringify([[...selected].sort(), next]);
    if (state === previous) return result.sort((a, b) => a.ref.localeCompare(b.ref));
    previous = state;
    requirements = next;
  }
  throw new ResolutionError("the dependency versions do not settle on one solution; pin a version explicitly");
}

function select(ref: string, requirements: readonly Requirement[], source: ResolveSource, preferred: string | undefined): string {
  const fits = (version: string) => requirements.every(({ range }) => satisfies(version, range));
  if (preferred !== undefined && fits(preferred)) return preferred;
  const all = source.versions(ref);
  const asked = requirements.map(({ range, from }) => `${range} (${from})`).join(", ");
  if (all.length === 0) throw new ResolutionError(`'${ref}' is not in the registry; required by ${requirements.map(({ from }) => from).join(", ")}`);
  const matching = all.filter(fits);
  const usable = matching.filter((version) => !source.isRevoked(ref, version)).sort(compareVersions);
  if (usable.length > 0) return usable.at(-1)!;
  if (matching.length > 0) throw new ResolutionError(`${ref}@${matching.join(", ")} has been revoked and cannot be installed`);
  const stable = all.filter((version) => !isPrerelease(version));
  throw new ResolutionError(`no version of '${ref}' satisfies ${asked}; available: ${(stable.length > 0 ? stable : all).join(", ")}`);
}
