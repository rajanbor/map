/**
 * The unified resource model.
 *
 * A resource is a directory of files (or one Markdown file) with a manifest. Three source
 * forms normalize to the same `Manifest`:
 *
 *   map.yaml       next to the content, for any type;
 *   frontmatter    in the entrypoint: Agent Skills `SKILL.md`, or a Markdown file whose
 *                  frontmatter has `type`;
 *   pattern.yaml   Pattern Schema v1, for patterns.
 *
 * Everything here is pure: callers pass files in and get data out, so the same code
 * validates a local workspace, a stored release, and an untrusted submission.
 */

import patternSchema from "../../../library/schemas/pattern.schema.json" with { type: "json" };
import resourceSchema from "../../../library/schemas/resource.schema.json" with { type: "json" };
import { isSafeRelativePath } from "./audit.ts";
import { contentIntegrity } from "./integrity.ts";
import { isRecord, validateJson } from "./json-schema.ts";
import { formatRef, isResourceId, parseRef } from "./ref.ts";
import { isRange, isVersion } from "./semver.ts";
import { parseSkillMetadata } from "./skill-metadata.ts";
import { typeInfo } from "./types.ts";
import { parseYaml } from "./yaml.ts";

export const SPEC_VERSION = 1;
export const MANIFEST_FILE = "map.yaml";
export const PATTERN_FILE = "pattern.yaml";
/** Used when an author has not declared a version. Such resources cannot be published. */
export const UNVERSIONED = "0.0.0";

export interface Author {
  readonly type: "anonymous" | "name" | "github";
  readonly name?: string;
  readonly url?: string;
}

export interface Dependency {
  /** Canonical reference, e.g. "skill/react-engineering". */
  readonly ref: string;
  readonly range: string;
}

export interface Manifest {
  readonly specVersion: typeof SPEC_VERSION;
  readonly type: string;
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly author?: Author;
  readonly license?: string;
  readonly categories: readonly string[];
  readonly tags: readonly string[];
  readonly aliases: readonly string[];
  readonly dependencies: readonly Dependency[];
  readonly compatibility?: string;
  readonly source?: string;
  readonly related: readonly string[];
  readonly created?: string;
  readonly updated?: string;
  readonly lifecycle: { readonly status: "experimental" | "active" | "deprecated"; readonly reason?: string; readonly replacedBy?: string };
  readonly entrypoint: string;
  /** Fields specific to the type, e.g. a pattern's MAP Score and guidance. */
  readonly spec: Readonly<Record<string, unknown>>;
}

export interface ResourceFile {
  /** POSIX path relative to the resource directory. */
  readonly path: string;
  readonly content: Buffer;
  readonly executable: boolean;
}

export type SourceForm = "manifest" | "frontmatter" | "agent-skill" | "pattern";

export interface Resource {
  readonly ref: string;
  readonly manifest: Manifest;
  readonly files: readonly ResourceFile[];
  readonly integrity: string;
  readonly form: SourceForm;
}

export interface BuildResult {
  /** Absent when the manifest is too broken to normalize. */
  readonly resource?: Resource;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

/** Claims only a registry can make. They get a specific error instead of "not allowed". */
const RESERVED = ["verified", "verification", "verificationStatus", "integrity", "checksum", "signature", "votes"];

export function buildResource(type: string, id: string, files: readonly ResourceFile[]): BuildResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const info = typeInfo(type);
  if (info === undefined) return { errors: [`unknown resource type '${type}'`], warnings };
  if (!isResourceId(id)) return { errors: [`'${id}' is not a valid resource id (use lowercase letters, digits, and hyphens)`], warnings };
  for (const file of files) if (!isSafeRelativePath(file.path)) errors.push(`unsafe file path ${JSON.stringify(file.path)}`);
  if (errors.length > 0) return { errors, warnings };

  const read = (path: string) => files.find((file) => file.path === path)?.content.toString("utf8");
  const manifestText = read(MANIFEST_FILE);
  const patternText = type === "pattern" ? read(PATTERN_FILE) : undefined;

  let form: SourceForm;
  let data: Record<string, unknown>;
  let entrypoint = info.entrypoint;
  try {
    if (manifestText !== undefined) {
      form = "manifest";
      data = mapping(parseYaml(manifestText), MANIFEST_FILE);
      if (patternText !== undefined) errors.push(`use either ${MANIFEST_FILE} or ${PATTERN_FILE}, not both`);
    } else if (patternText !== undefined) {
      form = "pattern";
      const pattern = mapping(parseYaml(patternText), PATTERN_FILE);
      errors.push(...reserved(pattern), ...validateJson(pattern, patternSchema).map((error) => `${PATTERN_FILE}: ${error}`));
      if (errors.length > 0) return { errors, warnings };
      data = fromPattern(pattern);
    } else {
      const single = files.length === 1 && files[0]!.path.endsWith(".md") ? files[0]!.path : undefined;
      entrypoint = single ?? info.entrypoint;
      const text = read(entrypoint);
      if (text === undefined) return { errors: [`missing ${MANIFEST_FILE} or ${info.entrypoint}`], warnings };
      const fence = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
      if (fence === null) return { errors: [`${entrypoint} needs YAML frontmatter, or add ${MANIFEST_FILE}`], warnings };
      data = mapping(parseYaml(fence[1]!.replaceAll("\r\n", "\n")), entrypoint);
      form = "frontmatter";
    }
  } catch (error) {
    return { errors: [...errors, error instanceof Error ? error.message : String(error)], warnings };
  }

  // A SKILL.md must stay a valid Agent Skill so any compatible agent can load it.
  if (type === "skill") {
    const skillText = read("SKILL.md");
    if (skillText === undefined) errors.push("a skill requires SKILL.md");
    else {
      const parsed = parseSkillMetadata(skillText, id.split("/").at(-1)!);
      errors.push(...parsed.errors.map((error) => `SKILL.md: ${error}`));
      warnings.push(...parsed.warnings.map((warning) => `SKILL.md: ${warning}`));
      if (form === "frontmatter") {
        form = "agent-skill";
        const raw = data["metadata"];
        // Both places are checked, so a skill cannot appear to carry a registry status.
        errors.push(...new Set([...reserved(data), ...(typeof raw === "object" && raw !== null ? reserved(raw as Record<string, unknown>) : [])]));
        if (parsed.metadata === undefined) return { errors, warnings };
        // The id of a linked skill also has its author: the name is only the last part.
        data = { ...fromSkill(parsed.metadata), id };
      }
    }
  }

  errors.push(...reserved(data), ...validateJson(data, resourceSchema).map((error) => `manifest: ${error}`));
  if (errors.length > 0) return { errors, warnings };

  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string).trim() : undefined);
  const list = (key: string) => (Array.isArray(data[key]) ? (data[key] as string[]) : []);
  if (text("type") !== undefined && text("type") !== type) errors.push(`manifest: $.type is '${text("type")}' but the directory holds type '${type}'`);
  if (text("id") !== undefined && text("id") !== id) errors.push(`manifest: $.id is '${text("id")}' but the directory is '${id}'`);

  const dependencies: Dependency[] = [];
  for (const value of list("dependencies")) {
    const [ref = "", range = "*"] = value.split("@", 2);
    try {
      parseRef(ref);
      if (!isRange(range)) throw new Error(`unsupported version range '${range}'`);
      if (ref === `${type}/${id}`) throw new Error("a resource cannot depend on itself");
      dependencies.push({ ref, range });
    } catch (error) {
      errors.push(`manifest: $.dependencies: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const related of list("related")) {
    try {
      parseRef(related);
    } catch (error) {
      errors.push(`manifest: $.related: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const finalEntrypoint = text("entrypoint") ?? entrypoint;
  if (!isSafeRelativePath(finalEntrypoint) || read(finalEntrypoint) === undefined) errors.push(`entrypoint '${finalEntrypoint}' does not exist`);
  else if (!finalEntrypoint.endsWith(".md")) errors.push(`entrypoint '${finalEntrypoint}' must be a Markdown file`);
  const version = text("version") ?? UNVERSIONED;
  if (text("version") === undefined) warnings.push("no version declared; a version is required before publishing");
  if (errors.length > 0) return { errors, warnings };

  const lifecycle = (data["lifecycle"] as Manifest["lifecycle"] | undefined) ?? { status: "active" as const };
  const manifest: Manifest = {
    specVersion: SPEC_VERSION,
    type,
    id,
    name: text("name") ?? titleCase(id),
    description: text("description")!.replace(/\s+/g, " "),
    version,
    ...(data["author"] !== undefined ? { author: data["author"] as Author } : {}),
    ...optional("license", text("license")),
    categories: list("categories"),
    tags: list("tags"),
    aliases: list("aliases"),
    dependencies,
    ...optional("compatibility", text("compatibility")),
    ...optional("source", text("source")),
    related: list("related"),
    ...optional("created", text("created")),
    ...optional("updated", text("updated")),
    lifecycle,
    entrypoint: finalEntrypoint,
    spec: isRecord(data["spec"]) ? data["spec"] : {},
  };
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : 1));
  return {
    resource: { ref: formatRef({ type, id }), manifest, files: sorted, integrity: contentIntegrity(sorted), form },
    errors,
    warnings,
  };
}

/** Problems that do not stop local use but do stop publication. */
export function publicationErrors(manifest: Manifest): string[] {
  const errors: string[] = [];
  if (manifest.version === UNVERSIONED || !isVersion(manifest.version)) errors.push("a published resource needs a version such as 1.0.0");
  if (manifest.license === undefined) errors.push("a published resource needs a license (SPDX identifier, for example MIT)");
  if (manifest.categories.length === 0) errors.push("a published resource needs at least one category");
  return errors;
}

function reserved(data: Record<string, unknown>): string[] {
  return RESERVED.filter((key) => Object.hasOwn(data, key)).map((key) => `'${key}' cannot be declared by an author; the registry assigns it`);
}

function mapping(node: unknown, where: string): Record<string, unknown> {
  if (!isRecord(node)) throw new Error(`${where} must contain a YAML mapping`);
  return node;
}

/** Pattern Schema v1 → common fields, with pattern-specific data under `spec`. */
function fromPattern(pattern: Record<string, unknown>): Record<string, unknown> {
  const related = [
    ...((pattern["related"] as string[] | undefined) ?? []),
    ...((pattern["relations"] as Array<{ target: string }> | undefined) ?? []).map((relation) => relation.target),
  ].map((id) => `pattern/${id}`);
  const spec: Record<string, unknown> = {};
  for (const key of ["kind", "maturity", "score", "when_to_use", "when_not_to_use", "relations", "references", "evidence"]) {
    if (pattern[key] !== undefined) spec[camel(key)] = pattern[key];
  }
  return {
    id: pattern["id"],
    name: pattern["name"],
    description: pattern["summary"],
    // Pattern categories are the second level of the AI branch in the taxonomy.
    categories: [`ai/${String(pattern["category"])}`],
    related: [...new Set(related)],
    ...(pattern["also_known_as"] !== undefined ? { aliases: pattern["also_known_as"] } : {}),
    ...(pattern["status"] === "deprecated" ? { lifecycle: { status: "deprecated" } } : {}),
    ...Object.fromEntries(["version", "author", "license", "tags", "created", "updated"].filter((key) => pattern[key] !== undefined).map((key) => [key, pattern[key]])),
    spec,
  };
}

/** Agent Skills frontmatter → common fields. MAP reads optional hints from `metadata`. */
function fromSkill(skill: NonNullable<ReturnType<typeof parseSkillMetadata>["metadata"]>): Record<string, unknown> {
  const meta = skill.metadata;
  const split = (value: string | undefined) => (value ?? "").split(",").map((item) => item.trim().toLowerCase()).filter((item) => item !== "");
  return {
    id: skill.name,
    name: meta["title"] ?? titleCase(skill.name),
    description: skill.description,
    ...(skill.license !== undefined ? { license: skill.license } : {}),
    ...(skill.compatibility !== undefined ? { compatibility: skill.compatibility } : {}),
    // Agent Skills do not require semantic versions; ignore values MAP cannot order.
    ...(meta["version"] !== undefined && isVersion(meta["version"]) ? { version: meta["version"] } : {}),
    ...(meta["author"] !== undefined ? { author: { type: "name", name: meta["author"] } } : {}),
    ...Object.fromEntries(["created", "updated"].filter((key) => meta[key] !== undefined).map((key) => [key, meta[key]])),
    categories: split(meta["category"]),
    tags: split(meta["tags"]),
  };
}

function optional<K extends string>(key: K, value: string | undefined): { [P in K]?: string } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]?: string });
}

export function titleCase(id: string): string {
  return id.split("/").at(-1)!.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function camel(key: string): string {
  return key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}
