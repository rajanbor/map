/**
 * Opens the resource part of the registry the CLI is already using (the same override,
 * cache, or bundled snapshot as the pattern catalog). Nothing here uses the network until
 * a release that the registry does not embed has to be downloaded.
 */

import type { RegistryReader } from "@missing-ai-patterns/core";
import { createRegistryReader, isKeyId, parseRegistryIndex, parseRequest } from "@missing-ai-patterns/core";
import { readWorkspaceConfig } from "../compiler/index.ts";
import { RegistryPatternCatalog } from "../knowledge/index.ts";
import type { Services } from "../services.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface OpenRegistry {
  readonly reader: RegistryReader;
  /** Recorded in the lockfile. */
  readonly name: string;
}

export async function openRegistry(services: Services, root: string, env: Env = process.env): Promise<OpenRegistry> {
  const config = await readWorkspaceConfig(services.storage, root);
  const trustedKeys = [...(config?.registry.trustedKeys ?? []), ...(env["MAP_TRUSTED_KEYS"] ?? "").split(",").map((key) => key.trim()).filter((key) => key !== "")];
  const bad = trustedKeys.find((key) => !isKeyId(key));
  if (bad !== undefined) throw new Error(`MAP_TRUSTED_KEYS contains an invalid key '${bad}'; expected ed25519:<43 characters>`);

  const document = services.catalog instanceof RegistryPatternCatalog ? await services.catalog.registry() : undefined;
  const api = env["MAP_REGISTRY_API"] ?? config?.registry.api ?? serverOf(document?.source.repository);
  return {
    name: document?.source.repository ?? "unknown",
    reader: createRegistryReader(parseRegistryIndex(document), {
      trustedKeys,
      ...(env["MAP_OFFLINE"] !== "1" ? { fetch: globalThis.fetch } : {}),
      ...(api !== undefined && api !== "" ? { fetchRelease: (ref, version) => downloadRelease(api, ref, version, env) } : {}),
    }),
  };
}

/**
 * The server that an index came from. A registry server leaves file content out of its index
 * and names its own address, without a path, as the source. An index built from a
 * repository names the repository, and has the content.
 */
function serverOf(source: string | undefined): string | undefined {
  if (source === undefined || !URL.canParse(source)) return undefined;
  const { origin, href } = new URL(source);
  return href === `${origin}/` ? origin : undefined;
}

const MAX_RELEASE_BYTES = 16 * 1024 * 1024;

async function downloadRelease(api: string, ref: string, version: string, env: Env): Promise<unknown> {
  if (env["MAP_OFFLINE"] === "1") throw new Error(`${ref}@${version} must be downloaded, but MAP_OFFLINE is set`);
  const url = apiUrl(api, `/v1/resources/${ref}/versions/${version}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`could not download ${ref}@${version}: HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > MAX_RELEASE_BYTES) throw new Error(`${ref}@${version} is larger than expected`);
  return JSON.parse(text);
}

/** Plain HTTP is only accepted for a server on this computer. */
export function apiUrl(api: string, path: string): string {
  const base = new URL(api);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && local)) throw new Error(`registry API must use https: ${api}`);
  return new URL(path, base).href;
}

export interface FoundResource {
  readonly ref: string;
  readonly range?: string;
}

/**
 * Turn user input into one reference out of `known`. Accepts `<type>/<id>`, a bare pattern
 * id, or a bare id that only one resource has. Returns undefined when nothing matches and
 * throws when several do.
 */
export function findRef(input: string, known: readonly string[]): FoundResource | undefined {
  const at = input.indexOf("@");
  const name = at === -1 ? input : input.slice(0, at);
  const range = at === -1 ? undefined : input.slice(at + 1);
  const matches = name.includes("/")
    ? parseRequest(input).candidates.map(({ type, id }) => `${type}/${id}`).filter((ref) => known.includes(ref))
    : known.filter((ref) => ref.slice(ref.indexOf("/") + 1) === name);
  // The id of a linked skill starts with its author, which can be left out: `pdf`, `owner/pdf`.
  if (matches.length === 0) matches.push(...known.filter((ref) => ref.slice(ref.indexOf("/") + 1) === name || (!name.includes("/") && ref.split("/").length === 3 && ref.endsWith(`/${name}`))));
  if (matches.length > 1) throw new Error(`'${name}' matches several resources: ${matches.join(", ")}. Use the full reference.`);
  return matches[0] === undefined ? undefined : { ref: matches[0], ...(range !== undefined ? { range } : {}) };
}
