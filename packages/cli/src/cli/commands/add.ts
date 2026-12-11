/**
 * Adopts a pattern from a registry that has no versioned releases (CLI 0.5 and earlier),
 * and explains why a planned pattern cannot be added yet. Writes prompt.md, acceptance.md,
 * and pattern.json into `.map/patterns/<category>/<slug>/`.
 */

import { join } from "node:path";
import type { CommandContext, CommandResult } from "../command.ts";
import { OK, FAILED } from "../command.ts";
import { MAP_DIR } from "../../config/index.ts";
import type { CatalogEntry } from "../../domain/index.ts";

export async function adoptCatalogPattern(ctx: CommandContext, id: string): Promise<CommandResult> {
  const { reporter, services } = ctx;
  const mapDir = join(ctx.cwd, MAP_DIR);
  if (!(await services.storage.exists(mapDir))) {
    reporter.error(`No ${MAP_DIR}/ workspace here. Run 'map init' first.`);
    return FAILED;
  }

  const entry = await services.catalog.get(id);
  if (entry === undefined) {
    reporter.error(`Unknown pattern id '${id}'.`);
    await suggest(ctx, id);
    return FAILED;
  }
  if (entry.status !== "published" || entry.files === undefined) {
    reporter.error(
      `'${id}' is not published yet (status: ${entry.status}) — there is nothing to add.`,
    );
    reporter.info("Track it in the MAP roadmap, or run 'map patterns --status=published'.");
    return FAILED;
  }

  // The registry may come from a downloaded cache, so its ids and file names are
  // untrusted input: refuse anything that could escape .map/patterns/.
  const unsafe = unsafePatternPaths(entry);
  if (unsafe.length > 0) {
    reporter.error(`'${id}' has unsafe registry paths (${unsafe.join(", ")}); refusing to write.`);
    reporter.info("Run 'map update' to refresh the registry, or report the registry entry.");
    return FAILED;
  }

  const targetDir = join(mapDir, "patterns", entry.id);
  const force = ctx.flags["force"] === true;
  const dryRun = ctx.flags["dryRun"] === true;
  if (!dryRun) await services.storage.ensureDir(targetDir);

  const files: ReadonlyArray<readonly [string, string]> = [
    ...Object.entries(entry.files),
    ["pattern.json", `${JSON.stringify(metadata(entry), null, 2)}\n`] as const,
  ];

  let created = 0;
  for (const [name, contents] of files) {
    const path = join(targetDir, name);
    const written = dryRun
      ? force || !(await services.storage.exists(path))
      : await services.storage.writeFile(path, contents, { overwrite: force });
    if (written) {
      created += 1;
      reporter.info(`${dryRun ? "would create" : "created"} ${MAP_DIR}/patterns/${entry.id}/${name}`);
    } else {
      reporter.warn(`${dryRun ? "would skip" : "skipped"} ${MAP_DIR}/patterns/${entry.id}/${name} (exists; use --force)`);
    }
  }

  if (dryRun) {
    reporter.success(`Would add '${entry.name}' (${created} file(s)). Nothing was written.`);
    return OK;
  }
  reporter.success(`Added '${entry.name}' (${created} file(s)).`);
  reporter.info("Paste prompt.md into your coding agent; verify with acceptance.md.");
  return OK;
}

const PATTERN_ID = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Pattern ids and embedded file names that could not be written safely. */
export function unsafePatternPaths(entry: CatalogEntry): readonly string[] {
  const unsafe: string[] = [];
  if (!PATTERN_ID.test(entry.id)) unsafe.push(`id ${JSON.stringify(entry.id)}`);
  for (const name of Object.keys(entry.files ?? {})) {
    if (!FILE_NAME.test(name) || name === "pattern.json") unsafe.push(`file ${JSON.stringify(name)}`);
  }
  return unsafe;
}

/** The metadata written next to the pattern files (everything but the files). */
function metadata(entry: CatalogEntry): Omit<CatalogEntry, "files"> {
  const { files: _files, ...rest } = entry;
  return rest;
}

async function suggest(ctx: CommandContext, query: string): Promise<void> {
  const text = query.split("/").pop() ?? query;
  const matches = await ctx.services.catalog.find({ text });
  if (matches.length > 0) {
    ctx.reporter.info(
      `Did you mean: ${matches.slice(0, 5).map((m) => m.id).join(", ")}?`,
    );
  } else {
    ctx.reporter.info("Browse ids with 'map patterns', or run 'map update' to get the latest list.");
  }
}
