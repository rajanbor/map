/**
 * Resource references: `<type>/<id>` with an optional `@<version or range>`.
 *
 * Pattern ids contain a slash (`retrieval/chunking`) and were used bare before other
 * resource types existed, so a bare pattern id is still accepted. `evaluation` is both a
 * resource type and a pattern category, so one input can name two resources; callers
 * check every candidate and report ambiguity.
 */

import { typeInfo } from "./types.ts";

export interface ResourceRef {
  readonly type: string;
  readonly id: string;
}

export interface RefRequest {
  readonly input: string;
  readonly candidates: readonly ResourceRef[];
  readonly range?: string;
}

const SEGMENT = "[a-z0-9]+(?:-[a-z0-9]+)*";
const ID = new RegExp(`^${SEGMENT}(?:/${SEGMENT})?$`);

export function isResourceId(id: string): boolean {
  return id.length <= 120 && ID.test(id);
}

export function formatRef(ref: ResourceRef): string {
  return `${ref.type}/${ref.id}`;
}

/** Parse a canonical reference. Throws when the type is unknown or the id is malformed. */
export function parseRef(text: string): ResourceRef {
  const slash = text.indexOf("/");
  const type = text.slice(0, slash);
  const id = text.slice(slash + 1);
  if (slash < 1 || typeInfo(type) === undefined || !isResourceId(id)) throw new Error(`invalid resource reference '${text}'; expected <type>/<id>`);
  return { type, id };
}

/** Parse user input, which may be a canonical reference or a bare pattern id. */
export function parseRequest(input: string): RefRequest {
  const at = input.indexOf("@");
  const name = at === -1 ? input : input.slice(0, at);
  const range = at === -1 ? undefined : input.slice(at + 1);
  const candidates: ResourceRef[] = [];
  const slash = name.indexOf("/");
  if (slash > 0) {
    const type = name.slice(0, slash);
    const id = name.slice(slash + 1);
    if (typeInfo(type) !== undefined && isResourceId(id)) candidates.push({ type, id });
  }
  if (slash > 0 && isResourceId(name)) candidates.push({ type: "pattern", id: name });
  if (candidates.length === 0) throw new Error(`invalid resource reference '${input}'; expected <type>/<id>, for example skill/react-engineering`);
  if (range === "") throw new Error(`'${input}' has an empty version`);
  return { input, candidates, ...(range !== undefined ? { range } : {}) };
}
