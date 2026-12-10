/**
 * `map explain <pattern-id>` — the decision-first view of one pattern.
 *
 * Renders what the registry knows: summary, when to use / when not to use,
 * MAP Score, related patterns, and references. For the full document, the
 * pattern's page in the map repository remains the source; explain is the
 * 30-second version at the terminal.
 */

import type { Command, CommandContext, CommandResult } from "../command.ts";
import { OK, FAILED } from "../command.ts";
import { DIMENSIONS, renderStars } from "@missing-ai-patterns/score";
import type { RegistryReader } from "@missing-ai-patterns/core";
import type { CatalogEntry } from "../../domain/index.ts";
import { findRef, openRegistry } from "../../resources/registry.ts";
import { typeLabel } from "./catalog.ts";

export const explainCommand: Command = {
  name: "explain",
  summary: "Compatible name for `map show`.",
  usage: "map explain <ref>",
  args: "<ref>",
  options: [{ flags: "--json", description: "machine-readable metadata" }],

  async run(ctx: CommandContext): Promise<CommandResult> {
    const { reporter, services } = ctx;
    const query = ctx.args[0];
    if (query === undefined) {
      reporter.error("Usage: map explain <pattern-id> (e.g. 'map explain retrieval/chunking')");
      return FAILED;
    }

    const { reader } = await openRegistry(services, ctx.cwd);
    const found = query.includes("/") || reader.refs().some((ref) => ref.endsWith(`/${query}`)) ? findRef(query, reader.refs()) : undefined;
    if (found !== undefined && (!found.ref.startsWith("pattern/") || found.range !== undefined)) {
      return showResource(ctx, reader, found.ref, found.range);
    }

    let entry = await services.catalog.get(found?.ref.slice("pattern/".length) ?? query.replace(/^pattern\//, ""));
    if (entry === undefined) {
      const matches = await services.catalog.find({ text: query });
      if (matches.length === 1) {
        entry = matches[0];
      } else if (matches.length > 1) {
        reporter.warn(`'${query}' matches ${matches.length} patterns:`);
        for (const match of matches.slice(0, 10)) {
          reporter.info(`  ${match.id} — ${match.name}`);
        }
        reporter.info("Run 'map explain <id>' with one of these ids.");
        return FAILED;
      }
    }
    if (entry === undefined) {
      reporter.error(`No pattern matches '${query}'. Browse the catalog with 'map patterns'.`);
      return FAILED;
    }

    if (ctx.flags["json"] === true) {
      const { files: _files, ...metadata } = entry;
      const release = reader.latest(`pattern/${entry.id}`);
      reporter.info(JSON.stringify({ ...metadata, ...(release !== undefined ? releaseFields(reader, release) : {}) }, null, 2));
    } else {
      render(ctx, entry, reader);
    }
    return OK;
  },
};

export const showCommand: Command = {
  ...explainCommand,
  name: "show",
  summary: "Show a resource: description, versions, trust, and relationships.",
  usage: "map show <ref[@version]> [--json]",
};

type IndexedRelease = NonNullable<ReturnType<RegistryReader["latest"]>>;

function releaseFields(reader: RegistryReader, release: IndexedRelease): Record<string, unknown> {
  return {
    ref: release.ref,
    type: release.manifest.type,
    version: release.version,
    versions: reader.versions(release.ref).map((entry) => entry.version),
    integrity: release.integrity,
    publishedAt: release.publishedAt,
    origin: release.origin,
    attribution: release.attribution,
    trust: reader.trust(release),
  };
}

function showResource(ctx: CommandContext, reader: RegistryReader, ref: string, version: string | undefined): CommandResult {
  const { reporter } = ctx;
  const release = version === undefined ? reader.latest(ref) : reader.versions(ref).find((entry) => entry.version === version);
  if (release === undefined) {
    reporter.error(`${ref} has no version ${version}. Available: ${reader.versions(ref).map((entry) => entry.version).join(", ")}.`);
    return FAILED;
  }
  const { manifest } = release;
  if (ctx.flags["json"] === true) {
    reporter.info(JSON.stringify({ ...releaseFields(reader, release), manifest }, null, 2));
    return OK;
  }
  reporter.info(`${manifest.name}  (${ref})`);
  reporter.info(`${typeLabel(manifest.type)} · license ${manifest.license ?? "not declared"}`);
  printRelease(reporter.info.bind(reporter), reader, release);
  reporter.info("");
  reporter.info(manifest.description);
  const print = reporter.info.bind(reporter);
  section(print, "Categories:", manifest.categories);
  section(print, "Tags:", manifest.tags);
  section(print, "Depends on:", manifest.dependencies.map((dependency) => `${dependency.ref} ${dependency.range}`));
  section(print, "Compatibility:", manifest.compatibility !== undefined ? [manifest.compatibility] : []);
  section(print, "Related:", manifest.related);
  reporter.info("");
  reporter.success(`Install it: 'map add ${ref}${version !== undefined ? `@${version}` : ""}'.`);
  return OK;
}

function printRelease(print: (message: string) => void, reader: RegistryReader, release: IndexedRelease): void {
  const trust = reader.trust(release);
  const versions = reader.versions(release.ref).map((entry) => entry.version);
  print(`version ${release.version}${versions.length > 1 ? ` (all: ${versions.join(", ")})` : ""} · published ${release.publishedAt.slice(0, 10)} by ${release.attribution.mode === "anonymous" ? "Anonymous" : (release.attribution.name ?? "unknown")}`);
  print(`${trust.status === "unverified" ? "not verified" : trust.status}: ${trust.reason}`);
}

function render(ctx: CommandContext, entry: CatalogEntry, reader: RegistryReader): void {
  const { reporter } = ctx;

  reporter.info(`${entry.name}  (${entry.id})`);
  reporter.info(`status: ${entry.status}${entry.maturity !== undefined ? ` · maturity: ${entry.maturity}` : ""}`);
  const release = reader.latest(`pattern/${entry.id}`);
  if (release !== undefined) printRelease(reporter.info.bind(reporter), reader, release);
  if (entry.alsoKnownAs !== undefined) {
    reporter.info(`also known as: ${entry.alsoKnownAs.join(", ")}`);
  }

  if (entry.summary !== undefined) {
    reporter.info("");
    reporter.info(entry.summary);
  }

  if (entry.score !== undefined) {
    reporter.info("");
    reporter.info("MAP Score:");
    for (const dim of DIMENSIONS) {
      reporter.info(`  ${dim.label.padEnd(22)} ${renderStars(entry.score[dim.id])}`);
    }
  }

  section(reporter.info.bind(reporter), "When to use:", entry.whenToUse);
  section(reporter.info.bind(reporter), "When NOT to use:", entry.whenNotToUse);
  section(reporter.info.bind(reporter), "Related patterns:", entry.related);
  section(reporter.info.bind(reporter), "References:", entry.references);

  reporter.info("");
  if (entry.status === "published" && entry.files !== undefined) {
    reporter.success(`Adopt it: 'map add ${entry.id}'.`);
  } else {
    reporter.warn("Not written yet — this entry comes from the MAP roadmap.");
  }
}

function section(
  print: (message: string) => void,
  title: string,
  items: readonly string[] | undefined,
): void {
  if (items === undefined || items.length === 0) return;
  print("");
  print(title);
  for (const item of items) print(`  - ${item}`);
}
