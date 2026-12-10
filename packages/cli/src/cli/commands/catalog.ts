/**
 * `map list` and `map search` — every resource type, plus planned patterns from the
 * roadmap. `map patterns` keeps its original pattern-only output.
 *
 * JSON output stays an array. Pattern entries keep the fields they always had; every entry
 * adds `ref` and `type`, and published ones add `version` and `trust`.
 */

import type { CatalogEntry } from "../../domain/index.ts";
import type { SearchDocument, SortOrder } from "@missing-ai-patterns/core";
import { RESOURCE_TYPES, SORT_ORDERS, createSearch, normalizeType, readMapLock, searchDocuments, typeInfo } from "@missing-ai-patterns/core";
import { openRegistry } from "../../resources/registry.ts";
import type { Command, CommandContext, CommandResult } from "../command.ts";
import { FAILED, OK } from "../command.ts";

interface Listed extends SearchDocument {
  readonly id: string;
  readonly status: string;
  readonly version?: string;
  readonly trust?: string;
  readonly pattern?: CatalogEntry;
}

const options = [
  { flags: "--type <type>", description: `filter by type (${RESOURCE_TYPES.map((info) => info.type).join(", ")})` },
  { flags: "--category <category>", description: "filter by category, including its subcategories" },
  { flags: "--tag <tag>", description: "filter by tag" },
  { flags: "--verified", description: "only versions with a verification record you trust" },
  { flags: "--status <status>", description: "filter by status (published, in-progress, planned)" },
  { flags: "--sort <order>", description: "relevance, newest, or updated" },
  { flags: "--json", description: "machine-readable output" },
] as const;

async function load(ctx: CommandContext): Promise<{ documents: Listed[]; search: (query: Parameters<ReturnType<typeof createSearch<Listed>>["search"]>[0]) => readonly Listed[] }> {
  const { reader } = await openRegistry(ctx.services, ctx.cwd);
  const patterns = new Map((await ctx.services.catalog.entries()).map((entry) => [`pattern/${entry.id}`, entry]));
  const published = searchDocuments(reader).map((document): Listed => {
    const entry = reader.latest(document.ref)!;
    const pattern = patterns.get(document.ref);
    return { ...document, id: entry.manifest.id, status: "published", version: entry.version, trust: reader.trust(entry).status, ...(pattern !== undefined ? { pattern } : {}) };
  });
  const others = [...patterns].filter(([ref]) => !published.some((document) => document.ref === ref)).map(([ref, pattern]): Listed => ({
    ref, type: "pattern", id: pattern.id, name: pattern.name, description: pattern.summary ?? "", categories: [pattern.category], tags: [], aliases: pattern.alsoKnownAs ?? [],
    verified: false, votes: 0, createdAt: "", updatedAt: "", status: pattern.status, pattern,
  }));
  const documents = [...published, ...others];
  const provider = createSearch(documents, reader.index.taxonomy);
  return { documents, search: (query) => provider.search({ ...query, limit: documents.length }).hits.map((hit) => hit.document) };
}

async function run(ctx: CommandContext, text: string | undefined): Promise<CommandResult> {
  const { reporter } = ctx;
  const flag = (name: string) => (typeof ctx.flags[name] === "string" && ctx.flags[name] !== "" ? (ctx.flags[name] as string) : undefined);
  const typeInput = flag("type");
  const type = typeInput === undefined ? undefined : normalizeType(typeInput);
  if (typeInput !== undefined && type === undefined) {
    reporter.error(`Unknown type '${typeInput}'. Use: ${RESOURCE_TYPES.map((info) => info.type).join(", ")}.`);
    return FAILED;
  }
  const sort = flag("sort");
  if (sort !== undefined && (!(SORT_ORDERS as readonly string[]).includes(sort) || sort === "popular")) {
    reporter.error("Unknown sort order. Use: relevance, newest, updated. Votes are only on the registry website.");
    return FAILED;
  }
  const status = flag("status");
  if (status !== undefined && !["published", "in-progress", "planned"].includes(status)) {
    reporter.error(`Unknown status '${status}'. Use: published, in-progress, planned.`);
    return FAILED;
  }

  const { search, documents } = await load(ctx);
  const category = flag("category");
  const tag = flag("tag");
  let found = search({
    ...(text !== undefined ? { text } : {}),
    ...(type !== undefined ? { type } : {}),
    ...(tag !== undefined ? { tag } : {}),
    ...(category !== undefined ? { category } : {}),
    ...(sort !== undefined ? { sort: sort as SortOrder } : {}),
    verified: ctx.flags["verified"] === true,
  });
  // Registries from before the taxonomy only know each pattern's own category.
  if (category !== undefined && found.length === 0) found = documents.filter((entry) => entry.pattern?.category === category && (type ?? "pattern") === "pattern" && text === undefined);
  if (status !== undefined) found = found.filter((entry) => entry.status === status);
  if (ctx.flags["installed"] === true) {
    const lock = await readMapLock(ctx.cwd);
    const installed = found.filter((entry) => lock.resources[entry.ref] !== undefined).map((entry) => ({ ...entry, version: lock.resources[entry.ref]!.version }));
    // Installed resources that left the registry are still installed.
    const gone = Object.entries(lock.resources).filter(([ref]) => text === undefined && type === undefined && category === undefined && !documents.some((entry) => entry.ref === ref && entry.status === "published"));
    found = [...installed, ...gone.map(([ref, entry]): Listed => ({ ref, type: ref.split("/")[0]!, id: ref.slice(ref.indexOf("/") + 1), name: ref, description: "not in the current registry", categories: [], tags: [], aliases: [], verified: false, votes: 0, createdAt: "", updatedAt: "", status: "published", version: entry.version }))];
  }

  if (ctx.flags["json"] === true) {
    reporter.info(JSON.stringify(found.map(toJson), null, 2));
    return OK;
  }
  if (found.length === 0) {
    reporter.warn(ctx.flags["installed"] === true ? "No registry resources are installed." : "Nothing matches.");
    return OK;
  }
  const published = found.filter((entry) => entry.status === "published").length;
  reporter.info(`${found.length} resource(s), ${published} published`);
  for (const [heading, entries] of text === undefined ? grouped(found) : [["", found] as const]) {
    if (heading !== "") {
      reporter.info("");
      reporter.info(`${heading}:`);
    }
    for (const entry of entries) {
      const details = [entry.version !== undefined ? entry.version : entry.status, entry.trust === "verified" ? "verified" : entry.trust !== undefined ? "not verified" : undefined].filter((value) => value !== undefined);
      reporter.info(`  ${entry.ref} — ${entry.name} (${details.join(", ")})`);
      if (entry.description !== "") reporter.info(`       ${entry.description.length > 90 ? `${entry.description.slice(0, 89)}…` : entry.description}`);
    }
  }
  reporter.info("");
  reporter.success("Read one with 'map show <ref>'. Install a published one with 'map add <ref>'.");
  return OK;
}

function grouped(entries: readonly Listed[]): Array<readonly [string, Listed[]]> {
  const groups = new Map<string, Listed[]>();
  for (const info of RESOURCE_TYPES) {
    for (const entry of entries.filter((candidate) => candidate.type === info.type)) {
      const heading = info.type === "pattern" ? `${info.plural}, ${entry.id.split("/")[0]}` : info.plural;
      groups.set(heading, [...(groups.get(heading) ?? []), entry]);
    }
  }
  return [...groups];
}

function toJson(entry: Listed): Record<string, unknown> {
  const { files: _files, ...legacy } = entry.pattern ?? { files: undefined };
  return {
    ...legacy,
    ...(entry.pattern === undefined ? { id: entry.id, name: entry.name, category: entry.categories[0], status: entry.status, summary: entry.description } : {}),
    ref: entry.ref,
    type: entry.type,
    ...(entry.tags.length > 0 ? { tags: entry.tags } : {}),
    ...(entry.version !== undefined ? { version: entry.version } : {}),
    ...(entry.trust !== undefined ? { trust: entry.trust } : {}),
  };
}

export const listCommand: Command = {
  name: "list",
  summary: "List resources in the registry, or the ones installed here.",
  usage: "map list [--type <type>] [--installed] [--json]",
  options: [...options.slice(0, 1), { flags: "--installed", description: "only resources installed in this project" }, ...options.slice(1)],
  run: (ctx) => run(ctx, undefined),
};

export const searchCommand: Command = {
  name: "search",
  summary: "Search resources by name, description, category, or tag.",
  usage: "map search [text...] [--type <type>] [--json]",
  args: "[text...]",
  options,
  run: (ctx) => run(ctx, ctx.args.length > 0 ? ctx.args.join(" ") : undefined),
};

/** Suggestions for an unknown reference. */
export async function similarRefs(ctx: CommandContext, input: string): Promise<readonly string[]> {
  const text = input.split("@")[0]!.split("/").pop()!.replaceAll("-", " ");
  return (await load(ctx)).search({ text }).slice(0, 5).map((entry) => entry.ref);
}

export const typeLabel = (type: string): string => typeInfo(type)?.label ?? type;
