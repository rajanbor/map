/**
 * Commands that act on resources in the project: `add`, `remove`, `diff`, `verify`,
 * `audit`, and `publish`. Resolution, integrity, trust, and file safety are in
 * `@missing-ai-patterns/core`; this file reads flags and prints results.
 */

import { join } from "node:path";
import type { AppliedResource, AuditReport, PlannedResource, RegistryReader, Resource, Trust } from "@missing-ai-patterns/core";
import { auditResource, diffFiles, discoverResources, diskStatus, encodeFile, planInstall, publicationErrors, readInstalled, readMapLock, removeResources, resourcePath, typeInfo } from "@missing-ai-patterns/core";
import { readWorkspaceConfig } from "../../compiler/index.ts";
import { MAP_DIR } from "../../config/index.ts";
import { lineDiff } from "../../resources/diff.ts";
import type { FoundResource } from "../../resources/registry.ts";
import { apiUrl, findRef, openRegistry } from "../../resources/registry.ts";
import type { Command, CommandContext, CommandResult } from "../command.ts";
import { FAILED, OK } from "../command.ts";
import { adoptCatalogPattern } from "./add.ts";
import { similarRefs } from "./catalog.ts";

const JSON_FLAG = { flags: "--json", description: "machine-readable output" } as const;
const FORCE_FLAG = { flags: "-f, --force", description: "replace edited or unrecognized files (a backup is kept)" } as const;
const DRY_RUN_FLAG = { flags: "--dry-run", description: "show what would change without writing" } as const;
const APPROVAL_FLAGS = [
  { flags: "--allow-scripts", description: "approve bundled scripts (keeps their execute permission; MAP never runs them)" },
  { flags: "--allow-risky", description: "approve high-severity audit findings" },
] as const;

const isOn = (ctx: CommandContext, flag: string) => ctx.flags[flag] === true;

function json(ctx: CommandContext, kind: string, payload: Record<string, unknown>): void {
  ctx.reporter.data(JSON.stringify({ schemaVersion: 1, kind, ...payload }, null, 2));
}

async function requireWorkspace(ctx: CommandContext): Promise<void> {
  if (!(await ctx.services.storage.exists(join(ctx.cwd, MAP_DIR)))) throw new Error(`No ${MAP_DIR}/ workspace here. Run 'map init' first.`);
}

/** Find each input in `known`, or fail with suggestions. */
async function find(ctx: CommandContext, inputs: readonly string[], known: readonly string[], where: string): Promise<FoundResource[]> {
  const found: FoundResource[] = [];
  for (const input of inputs) {
    const match = findRef(input, known);
    if (match === undefined) {
      const similar = where === "the registry" ? await similarRefs(ctx, input) : [];
      throw new Error(`'${input}' is not in ${where}.${similar.length > 0 ? ` Did you mean: ${similar.join(", ")}?` : ""}${where === "the registry" ? " Run 'map update' to get the latest list." : ""}`);
    }
    found.push(match);
  }
  return found;
}

// --- add and update ----------------------------------------------------------

export const addCommand: Command = {
  name: "add",
  summary: "Install resources from the registry into .map/.",
  usage: "map add <ref[@version]...> [--dry-run] [--force] [--allow-scripts] [--allow-risky] [--json]",
  args: "<ref...>",
  options: [DRY_RUN_FLAG, FORCE_FLAG, ...APPROVAL_FLAGS, JSON_FLAG],

  async run(ctx: CommandContext): Promise<CommandResult> {
    await requireWorkspace(ctx);
    const { reader, name } = await openRegistry(ctx.services, ctx.cwd);
    // A pattern that is planned, or that comes from a registry without releases, is handled
    // by the original pattern-only path.
    const [first] = ctx.args;
    if (ctx.args.length === 1 && first !== undefined && findRef(first, reader.refs()) === undefined) {
      const id = first.replace(/^pattern\//, "");
      if ((await ctx.services.catalog.get(id)) !== undefined || /^[a-z0-9-]+\/[a-z0-9-]+$/.test(id)) return adoptCatalogPattern(ctx, id);
    }
    return install(ctx, reader, name, await find(ctx, ctx.args, reader.refs(), "the registry"));
  },
};

/** `map update <ref...>` and `map update --all`. */
export async function updateInstalled(ctx: CommandContext): Promise<CommandResult> {
  await requireWorkspace(ctx);
  const lock = await readMapLock(ctx.cwd);
  const refs = ctx.args.length > 0 ? await find(ctx, ctx.args, Object.keys(lock.resources), `${MAP_DIR}/map.lock`) : Object.keys(lock.resources).filter((ref) => lock.resources[ref]!.requested !== undefined).map((ref) => ({ ref }));
  if (refs.length === 0) {
    ctx.reporter.info("No registry resources are installed.");
    return OK;
  }
  const { reader, name } = await openRegistry(ctx.services, ctx.cwd);
  return install(ctx, reader, name, refs, new Set(ctx.args.length > 0 ? refs.map(({ ref }) => ref) : Object.keys(lock.resources)), isOn(ctx, "check"));
}

async function install(ctx: CommandContext, reader: RegistryReader, registryName: string, requests: readonly FoundResource[], update?: ReadonlySet<string>, check = false): Promise<CommandResult> {
  const plan = await planInstall(ctx.cwd, reader, requests, {
    approve: { scripts: isOn(ctx, "allowScripts"), risky: isOn(ctx, "allowRisky") },
    force: isOn(ctx, "force"),
    registryName,
    ...(update !== undefined ? { update } : {}),
  });
  const write = plan.ok && !isOn(ctx, "dryRun") && !check;
  const results: readonly AppliedResource[] = write ? await plan.apply() : plan.resources;
  if (isOn(ctx, "json")) {
    json(ctx, "map.install-result", { ok: plan.ok, written: write, resources: results.map(summary) });
    return plan.ok ? OK : FAILED;
  }
  for (const item of results) printPlanned(ctx, item, write);
  if (!plan.ok) {
    ctx.reporter.error("Nothing was installed.");
    return FAILED;
  }
  const changed = results.filter((item) => item.action !== "unchanged");
  if (changed.length === 0) ctx.reporter.success("Already up to date.");
  else if (!write) ctx.reporter.success(`Would change ${changed.length} resource(s). Nothing was written.`);
  else {
    ctx.reporter.success(`Installed ${changed.length} resource(s); recorded in ${MAP_DIR}/map.lock.`);
    for (const { ref } of changed.filter((item) => item.ref.startsWith("skill/"))) {
      ctx.reporter.info(`Make it available to your coding agents with 'map skills add ${ref.slice("skill/".length)} --source workspace'.`);
    }
    ctx.reporter.info("Run 'map sync' to list new resources in your agent files.");
  }
  return OK;
}

function summary(item: AppliedResource): Record<string, unknown> {
  return {
    ref: item.ref, version: item.version, from: item.from, action: item.action, reason: item.reason, path: item.path, direct: item.direct,
    trust: item.trust, missingApprovals: item.missingApprovals, capabilities: item.audit.capabilities, findings: item.audit.findings, backup: item.backup,
  };
}

function printPlanned(ctx: CommandContext, item: PlannedResource & { readonly backup?: string }, written: boolean): void {
  const { reporter } = ctx;
  const version = item.from !== undefined && item.from !== item.version ? `${item.from} → ${item.version}` : item.version;
  const line = `${item.ref} ${version}${item.direct ? "" : " (dependency)"}`;
  if (item.action === "conflict") reporter.error(`${line}: ${item.reason ?? "conflict"}`);
  else reporter.info(`${item.action === "unchanged" ? "unchanged" : written ? `${item.action === "install" ? "installed" : "updated"}` : `would ${item.action}`} ${line} in ${item.path}`);
  reporter.info(`   ${describeTrust(item.trust)}`);
  printAudit(ctx, item.audit);
  for (const approval of item.missingApprovals) {
    reporter.error(approval === "scripts" ? `${item.ref} bundles scripts; review them, then pass --allow-scripts` : `${item.ref} has high-severity findings; review them, then pass --allow-risky`);
  }
  if (item.backup !== undefined) reporter.info(`   previous files kept in ${item.backup}`);
}

const describeTrust = (trust: Trust): string => (trust.status === "verified" ? `verified (${trust.reason}); review content before use` : `${trust.status === "unverified" ? "not verified" : trust.status} (${trust.reason})`);

function printAudit(ctx: CommandContext, audit: AuditReport): void {
  if (audit.capabilities.scripts.length > 0) ctx.reporter.info(`   scripts: ${audit.capabilities.scripts.join(", ")}`);
  for (const finding of audit.findings.filter((entry) => entry.severity !== "info")) {
    ctx.reporter.warn(`${finding.severity} ${finding.rule} ${finding.file}${finding.line !== undefined ? `:${finding.line}` : ""} ${finding.message}`);
  }
}

// --- remove -------------------------------------------------------------------

export const removeCommand: Command = {
  name: "remove",
  summary: "Remove installed resources and dependencies nothing else needs.",
  usage: "map remove <ref...> [--force] [--json]",
  args: "<ref...>",
  options: [{ flags: "-f, --force", description: "remove files even if they were edited" }, JSON_FLAG],

  async run(ctx: CommandContext): Promise<CommandResult> {
    await requireWorkspace(ctx);
    const lock = await readMapLock(ctx.cwd);
    const refs = (await find(ctx, ctx.args, Object.keys(lock.resources), `${MAP_DIR}/map.lock`)).map(({ ref }) => ref);
    const results = await removeResources(ctx.cwd, refs, { force: isOn(ctx, "force") });
    const ok = results.every((result) => result.status === "removed");
    if (isOn(ctx, "json")) json(ctx, "map.remove-result", { ok, resources: results });
    else {
      for (const result of results) {
        if (result.status === "removed") ctx.reporter.success(result.message);
        else ctx.reporter.error(result.message);
        for (const file of result.kept) ctx.reporter.info(`   kept ${file} (not installed by MAP)`);
      }
    }
    return ok ? OK : FAILED;
  },
};

// --- diff ---------------------------------------------------------------------

export const diffCommand: Command = {
  name: "diff",
  summary: "Compare an installed resource with a registry version.",
  usage: "map diff <ref[@version]> [--json]",
  args: "<ref>",
  options: [JSON_FLAG],

  async run(ctx: CommandContext): Promise<CommandResult> {
    await requireWorkspace(ctx);
    const lock = await readMapLock(ctx.cwd);
    const [{ ref, range }] = (await find(ctx, ctx.args.slice(0, 1), Object.keys(lock.resources), `${MAP_DIR}/map.lock`)) as [FoundResource];
    const { reader } = await openRegistry(ctx.services, ctx.cwd);
    const version = range ?? reader.latest(ref)?.version;
    if (version === undefined) throw new Error(`${ref} is no longer in the registry`);
    const entry = lock.resources[ref]!;
    const changes = diffFiles(await readInstalled(ctx.cwd, ref, entry), (await reader.load(ref, version)).resource.files);
    if (isOn(ctx, "json")) {
      json(ctx, "map.diff-result", { ref, installed: entry.version, compared: version, changes });
      return OK;
    }
    ctx.reporter.info(`${ref}: installed ${entry.version}, compared with ${version}`);
    for (const change of changes) {
      ctx.reporter.info("");
      ctx.reporter.info(`${change.status} ${change.path}`);
      const binary = (change.status !== "added" && change.before === undefined) || (change.status !== "removed" && change.after === undefined);
      for (const line of binary ? ["(binary file)"] : lineDiff(change.before ?? "", change.after ?? "")) ctx.reporter.info(`  ${line}`);
    }
    ctx.reporter.success(changes.length === 0 ? "No differences." : `${changes.length} file(s) differ.`);
    return OK;
  },
};

// --- verify -------------------------------------------------------------------

export interface VerifyResult {
  readonly ref: string;
  readonly version: string;
  readonly files: "match" | "modified" | "missing" | "unsafe";
  readonly trust: Trust;
}

/** Compare installed files with the lockfile and evaluate trust. Uses no network. */
export async function verifyInstalled(ctx: Pick<CommandContext, "cwd" | "services">, refs?: readonly string[]): Promise<VerifyResult[]> {
  const lock = await readMapLock(ctx.cwd);
  const { reader } = await openRegistry(ctx.services, ctx.cwd);
  const results: VerifyResult[] = [];
  for (const ref of refs ?? Object.keys(lock.resources).sort()) {
    const entry = lock.resources[ref]!;
    const { state } = await diskStatus(ctx.cwd, resourcePath(ref), entry);
    results.push({
      ref,
      version: entry.version,
      files: state.kind === "clean" ? "match" : state.kind === "modified" ? "modified" : state.kind === "missing" ? "missing" : "unsafe",
      trust: reader.trust({ ref, version: entry.version, integrity: entry.integrity }),
    });
  }
  return results;
}

export const isHealthy = (result: VerifyResult): boolean => result.files === "match" && result.trust.status !== "revoked" && result.trust.status !== "invalid";

export const verifyCommand: Command = {
  name: "verify",
  summary: "Check installed resources against the lockfile and their verification records.",
  usage: "map verify [ref...] [--require-verified] [--json]",
  args: "[ref...]",
  options: [{ flags: "--require-verified", description: "also fail when a resource has no trusted verification record" }, JSON_FLAG],

  async run(ctx: CommandContext): Promise<CommandResult> {
    await requireWorkspace(ctx);
    const lock = await readMapLock(ctx.cwd);
    const refs = ctx.args.length > 0 ? (await find(ctx, ctx.args, Object.keys(lock.resources), `${MAP_DIR}/map.lock`)).map(({ ref }) => ref) : undefined;
    const results = await verifyInstalled(ctx, refs);
    const passes = (result: VerifyResult) => isHealthy(result) && (!isOn(ctx, "requireVerified") || result.trust.status === "verified");
    const ok = results.every(passes);
    if (isOn(ctx, "json")) json(ctx, "map.verify-result", { ok, resources: results });
    else {
      for (const result of results) {
        const line = `${result.ref} ${result.version}: files ${result.files === "match" ? "match the lockfile" : result.files}; ${describeTrust(result.trust)}`;
        if (passes(result)) ctx.reporter.info(line);
        else ctx.reporter.error(line);
      }
      if (results.length === 0) ctx.reporter.info("No registry resources are installed.");
      else if (ok) ctx.reporter.success(`${results.length} resource(s) checked.`);
    }
    return ok ? OK : FAILED;
  },
};

// --- audit --------------------------------------------------------------------

export const auditCommand: Command = {
  name: "audit",
  summary: "Scan resources for unsafe instructions, scripts, and file problems.",
  usage: "map audit [ref...] [--json]",
  args: "[ref...]",
  options: [JSON_FLAG],

  async run(ctx: CommandContext): Promise<CommandResult> {
    const local = await discoverResources(join(ctx.cwd, MAP_DIR));
    const lock = await readMapLock(ctx.cwd);
    const { reader } = await openRegistry(ctx.services, ctx.cwd);
    const subjects: Array<{ readonly where: string; readonly resource: Resource }> = [];
    const broken: string[] = [];
    const addLocal = (ref: string) => {
      const entry = local.find((candidate) => candidate.ref === ref)!;
      if (entry.resource === undefined) broken.push(`${ref}: ${entry.errors.join("; ")}`);
      else subjects.push({ where: `${MAP_DIR}/${entry.path}`, resource: entry.resource });
    };
    if (ctx.args.length === 0) for (const entry of local) addLocal(entry.ref);
    for (const input of ctx.args) {
      const here = findRef(input, local.map((entry) => entry.ref));
      if (here !== undefined && here.range === undefined) addLocal(here.ref);
      else {
        const [{ ref, range }] = (await find(ctx, [input], reader.refs(), "the registry")) as [FoundResource];
        subjects.push({ where: "registry", resource: (await reader.load(ref, range ?? reader.latest(ref)!.version)).resource });
      }
    }

    const results = subjects.map(({ where, resource }) => {
      const audit = auditResource(resource);
      const approved = lock.resources[resource.ref]?.approvals;
      const unapproved = typeInfo(resource.manifest.type)!.instructs ? audit.approvals.filter((approval) => approved?.[approval] !== true) : [];
      return { ref: resource.ref, version: resource.manifest.version, where, ok: !audit.blocked && unapproved.length === 0, unapproved, audit };
    });
    const ok = broken.length === 0 && results.every((result) => result.ok);
    if (isOn(ctx, "json")) json(ctx, "map.audit-result", { ok, resources: results, errors: broken });
    else {
      for (const error of broken) ctx.reporter.error(error);
      for (const result of results) {
        ctx.reporter.info(`${result.ref} ${result.version} (${result.where})${result.audit.findings.every((finding) => finding.severity === "info") ? ": no findings" : ""}`);
        printAudit(ctx, result.audit);
      }
      const message = `${results.length} resource(s) scanned. The scan finds known patterns and cannot prove that content is safe.`;
      if (ok) ctx.reporter.success(message);
      else ctx.reporter.error(message);
    }
    return ok ? OK : FAILED;
  },
};

// --- publish ------------------------------------------------------------------

export const publishCommand: Command = {
  name: "publish",
  summary: "Submit a resource from this workspace to a registry for review.",
  usage: "map publish <ref> [--registry-api <url>] [--name <name>] [--yes] [--json]",
  args: "<ref>",
  options: [
    { flags: "--registry-api <url>", description: "registry server (default: registry.api or MAP_REGISTRY_API)" },
    { flags: "--name <name>", description: "display name to show; without it the submission is anonymous" },
    { flags: "-y, --yes", description: "submit; without it the command only checks the resource" },
    JSON_FLAG,
  ],

  async run(ctx: CommandContext): Promise<CommandResult> {
    await requireWorkspace(ctx);
    const local = await discoverResources(join(ctx.cwd, MAP_DIR));
    const [{ ref }] = (await find(ctx, ctx.args.slice(0, 1), local.map((entry) => entry.ref), `${MAP_DIR}/`)) as [FoundResource];
    const entry = local.find((candidate) => candidate.ref === ref)!;
    const problems = [...entry.errors, ...(entry.resource !== undefined ? publicationErrors(entry.resource.manifest) : [])];
    if (entry.resource === undefined || problems.length > 0) throw new Error(`${ref} cannot be published:\n  ${problems.join("\n  ")}`);
    const { resource } = entry;
    const audit = auditResource(resource);
    if (audit.blocked) throw new Error(`${ref} failed file safety checks; run 'map audit ${ref}'`);

    const flag = (name: string) => (typeof ctx.flags[name] === "string" ? (ctx.flags[name] as string) : undefined);
    const config = await readWorkspaceConfig(ctx.services.storage, ctx.cwd);
    const api = flag("registryApi") ?? process.env["MAP_REGISTRY_API"] ?? config?.registry.api;
    const displayName = flag("name");
    const quiet = isOn(ctx, "json");
    if (!quiet) {
      ctx.reporter.info(`${ref} ${resource.manifest.version}, license ${resource.manifest.license}, ${resource.files.length} file(s):`);
      for (const file of resource.files) ctx.reporter.info(`   ${file.path} (${file.content.length} bytes)`);
      printAudit(ctx, audit);
    }
    if (!isOn(ctx, "yes")) {
      if (quiet) json(ctx, "map.publish-result", { submitted: false, ref, version: resource.manifest.version });
      else ctx.reporter.success(`Ready to submit${api !== undefined ? ` to ${api}` : ""} ${displayName !== undefined ? `as '${displayName}'` : "anonymously"}. These files become public after review. Pass --yes to submit.`);
      return OK;
    }
    if (api === undefined || api === "") throw new Error("no registry server is configured; pass --registry-api <url>, or set registry.api in map.config.json");

    const response = await fetch(apiUrl(api, "/v1/submissions"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: resource.manifest.type,
        id: resource.manifest.id,
        files: resource.files.map(encodeFile),
        attribution: displayName !== undefined ? { mode: "name", name: displayName } : { mode: "anonymous" },
        rightsConfirmed: true,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await response.json().catch(() => ({}))) as { data?: { id: string; state: string; statusUrl: string }; error?: { message: string; details?: string[] } };
    if (!response.ok || body.data === undefined) {
      throw new Error([`the registry did not accept the submission (HTTP ${response.status}): ${body.error?.message ?? "no details"}`, ...(body.error?.details ?? [])].join("\n  "));
    }
    if (quiet) json(ctx, "map.publish-result", { submitted: true, ref, version: resource.manifest.version, ...body.data });
    else {
      ctx.reporter.success(`Submitted for review (state: ${body.data.state}). It cannot be installed until a moderator publishes it.`);
      ctx.reporter.info(`Follow it at ${body.data.statusUrl}. Keep this link private; it gives access to your submission.`);
    }
    return OK;
  },
};
