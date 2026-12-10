#!/usr/bin/env node
/** Validate MAP schema fixtures and repository manifests without network access. */

import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { JsonSchema } from "../../packages/core/src/index.ts";
import { discoverResources, isRecord, parseTaxonomy, parseYaml, validateJson } from "../../packages/core/src/index.ts";

const WORKSPACE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const SCHEMA_ROOT = join(WORKSPACE_ROOT, "library/schemas");
const DRAFT = "https://json-schema.org/draft/2020-12/schema";

interface Contract {
  readonly name: string;
  readonly schema: string;
  readonly fixtures: string;
}

const CONTRACTS: readonly Contract[] = [
  { name: "document", schema: "document.schema.json", fixtures: "document" },
  { name: "project", schema: "project.schema.json", fixtures: "project" },
  { name: "decision", schema: "decision.schema.json", fixtures: "decision" },
  { name: "pattern", schema: "pattern.schema.json", fixtures: "pattern" },
  { name: "scan-result", schema: "scan-result.schema.json", fixtures: "scan-result" },
  { name: "recommendation-result", schema: "recommendation-result.schema.json", fixtures: "recommendation-result" },
  { name: "skills-lock", schema: "skills-lock.schema.json", fixtures: "skills-lock" },
  { name: "project-profile", schema: "project-profile.schema.json", fixtures: "project-profile" },
  { name: "plan", schema: "plan.schema.json", fixtures: "plan" },
  { name: "resource", schema: "resource.schema.json", fixtures: "resource" },
  { name: "link", schema: "link.schema.json", fixtures: "link" },
  { name: "taxonomy", schema: "taxonomy.schema.json", fixtures: "taxonomy" },
  { name: "verification-record", schema: "verification-record.schema.json", fixtures: "verification-record" },
  { name: "map-lock", schema: "map-lock.schema.json", fixtures: "map-lock" },
];

const failures: string[] = [];
const schemaRegistry = new Map<string, JsonSchema>();

// `validate-schemas.ts --check <schema-file> <json-file>` validates one document,
// so tests can assert that real CLI output matches the published contract.
const checkIndex = process.argv.indexOf("--check");
if (checkIndex !== -1) {
  const [schemaName, documentPath] = process.argv.slice(checkIndex + 1);
  if (schemaName === undefined || documentPath === undefined) {
    process.stderr.write("usage: validate-schemas.ts --check <name>.schema.json <document.json>\n");
    process.exit(2);
  }
  const schema = await readJson(join(SCHEMA_ROOT, schemaName)) as Record<string, unknown>;
  const errors = validate(await readJson(documentPath), schema);
  if (errors.length > 0) {
    errors.forEach((error) => process.stderr.write(`error: ${error}\n`));
    process.exit(1);
  }
  process.stdout.write(`${documentPath}: valid ${schemaName}\n`);
  process.exit(0);
}

for (const contract of CONTRACTS) {
  const schema = await readJson(join(SCHEMA_ROOT, contract.schema)) as Record<string, unknown>;
  schemaRegistry.set(contract.schema, schema);
  if (typeof schema.$id === "string") schemaRegistry.set(schema.$id, schema);
}

for (const contract of CONTRACTS) {
  const schemaPath = join(SCHEMA_ROOT, contract.schema);
  const schema = schemaRegistry.get(contract.schema) as Record<string, unknown>;
  if (schema.$schema !== DRAFT) {
    failures.push(`${display(schemaPath)}: $schema must be ${DRAFT}`);
    continue;
  }

  const fixtureRoot = join(SCHEMA_ROOT, "fixtures", contract.fixtures);
  const validPaths = await jsonFiles(join(fixtureRoot, "valid"));
  const invalidPaths = await jsonFiles(join(fixtureRoot, "invalid"));
  if (validPaths.length === 0 || invalidPaths.length < 3) {
    failures.push(`${display(fixtureRoot)}: requires valid and at least three invalid fixtures`);
  }

  for (const fixturePath of validPaths) {
    const errors = validate(await readJson(fixturePath), schema);
    if (errors.length > 0) {
      failures.push(`${display(fixturePath)}: expected valid; ${withRemediation(errors[0]!)}`);
    }
  }
  for (const fixturePath of invalidPaths) {
    const errors = validate(await readJson(fixturePath), schema);
    if (errors.length === 0) {
      failures.push(`${display(fixturePath)}: expected invalid; add a failing field`);
    }
  }
}

const projectSchema = await readJson(join(SCHEMA_ROOT, "project.schema.json")) as Record<string, unknown>;
for (const [name, value] of [
  [".map/map.config.json", await readJson(join(WORKSPACE_ROOT, ".map/map.config.json"))],
  ["packages/cli/templates/workspace/map.config.json", await renderedInitConfig()],
] as const) {
  const errors = validate(value, projectSchema);
  if (errors.length > 0) failures.push(`${name}: ${withRemediation(errors[0]!)}`);
}

await validateDecisionDocuments();
await validatePatternDocuments();
await validateResources();

if (failures.length > 0) {
  failures.forEach((failure) => process.stderr.write(`error: ${failure}\n`));
  process.stderr.write(`schema validation failed with ${failures.length} error(s).\n`);
  process.exit(1);
}

process.stdout.write(`schemas OK: ${CONTRACTS.length} contracts, repository and init manifests valid.\n`);

function validate(value: unknown, schema: JsonSchema): string[] {
  return validateJson(value, schema, (resource) => schemaRegistry.get(resource));
}

async function validateDecisionDocuments(): Promise<void> {
  const directory = join(WORKSPACE_ROOT, ".map/decisions");
  const paths = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && /^\d{4}-.+\.md$/.test(entry.name))
    .map((entry) => join(directory, entry.name))
    .sort();
  const schema = schemaRegistry.get("decision.schema.json") as Record<string, unknown>;
  const ids = new Set<string>();
  const documents: Array<{ path: string; metadata: Record<string, unknown> }> = [];

  for (const path of paths) {
    const source = await readFile(path, "utf8");
    const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
    if (match === null) {
      failures.push(`${display(path)}: typed decision requires YAML frontmatter`);
      continue;
    }
    const parsed = parseYaml(match[1]!);
    if (!isRecord(parsed)) {
      failures.push(`${display(path)}: frontmatter must be a mapping`);
      continue;
    }
    const errors = validate(parsed, schema);
    if (errors.length > 0) failures.push(`${display(path)}: ${withRemediation(errors[0]!)}`);
    if (typeof parsed.id === "string") ids.add(parsed.id);
    documents.push({ path, metadata: parsed });

    if (parsed.status === "accepted") {
      for (const heading of ["Context", "Decision", "Consequences", "Verification"]) {
        if (!hasNonEmptySection(source, heading)) {
          failures.push(`${display(path)}: accepted decision requires a non-empty '${heading}' section`);
        }
      }
    }
  }

  for (const document of documents) {
    const references = [
      ...(Array.isArray(document.metadata.supersedes) ? document.metadata.supersedes : []),
      ...(typeof document.metadata.supersededBy === "string" ? [document.metadata.supersededBy] : []),
    ];
    references.forEach((reference) => {
      if (typeof reference === "string" && !ids.has(reference)) {
        failures.push(`${display(document.path)}: decision reference '${reference}' does not exist`);
      }
    });
  }
}

async function validatePatternDocuments(): Promise<void> {
  const patternsRoot = join(WORKSPACE_ROOT, ".map/patterns");
  const categoryEntries = await readdir(patternsRoot, { withFileTypes: true });
  const schema = schemaRegistry.get("pattern.schema.json") as Record<string, unknown>;
  const ids = new Set<string>();
  const records: Array<{ path: string; metadata: Record<string, unknown> }> = [];

  for (const categoryEntry of categoryEntries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!categoryEntry.isDirectory() || categoryEntry.name.startsWith("_")) continue;
    const categoryRoot = join(patternsRoot, categoryEntry.name);
    const patternEntries = await readdir(categoryRoot, { withFileTypes: true });
    for (const patternEntry of patternEntries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!patternEntry.isDirectory() || patternEntry.name.startsWith("_")) continue;
      const patternRoot = join(categoryRoot, patternEntry.name);
      const path = join(patternRoot, "pattern.yaml");
      try {
        const parsed = parseYaml(await readFile(path, "utf8"));
        if (!isRecord(parsed)) {
          failures.push(`${display(path)}: pattern metadata must be a mapping`);
          continue;
        }
        const errors = validate(parsed, schema);
        if (errors.length > 0) failures.push(`${display(path)}: ${withRemediation(errors[0]!)}`);

        const expectedId = `${categoryEntry.name}/${patternEntry.name}`;
        if (parsed.id !== expectedId) failures.push(`${display(path)}: $.id must equal directory id '${expectedId}'`);
        if (parsed.category !== categoryEntry.name) {
          failures.push(`${display(path)}: $.category must equal directory category '${categoryEntry.name}'`);
        }
        if (parsed.slug !== undefined && parsed.slug !== patternEntry.name) {
          failures.push(`${display(path)}: $.slug must equal directory slug '${patternEntry.name}'`);
        }
        if (typeof parsed.id === "string") {
          if (ids.has(parsed.id)) failures.push(`${display(path)}: duplicate pattern id '${parsed.id}'`);
          ids.add(parsed.id);
        }
        for (const requiredFile of ["README.md", "prompt.md", "acceptance.md", "diagram.mmd"]) {
          try {
            await readFile(join(patternRoot, requiredFile), "utf8");
          } catch {
            failures.push(`${display(patternRoot)}: published pattern requires ${requiredFile}`);
          }
        }
        records.push({ path, metadata: parsed });
      } catch (error) {
        failures.push(`${display(path)}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  const catalogIds = new Set<string>();
  // The bundled snapshot is tracked, unlike the generated library/dist artifact, and
  // contains the complete roadmap catalog needed for referential validation in CI.
  const registry = await readJson(
    join(WORKSPACE_ROOT, "packages/cli/registry-snapshot/registry.json"),
  );
  if (isRecord(registry) && Array.isArray(registry.patterns)) {
    for (const entry of registry.patterns.filter(isRecord)) {
      if (typeof entry.id === "string") catalogIds.add(entry.id);
    }
  }
  for (const record of records) {
    for (const target of relationTargets(record.metadata)) {
      if (!catalogIds.has(target) && !ids.has(target)) {
        failures.push(`${display(record.path)}: relationship target '${target}' does not exist in the catalog`);
      }
    }
  }
}

/** Every resource type goes through the loader that the CLI and registry use. */
async function validateResources(): Promise<void> {
  const mapDir = join(WORKSPACE_ROOT, ".map");
  try {
    parseTaxonomy(await readFile(join(mapDir, "taxonomy.yaml"), "utf8"));
  } catch (error) {
    failures.push(`.map/taxonomy.yaml: ${error instanceof Error ? error.message : String(error)}`);
  }
  for (const { path, errors } of await discoverResources(mapDir)) failures.push(...errors.map((error) => `.map/${path}: ${error}`));
}

function relationTargets(metadata: Record<string, unknown>): string[] {
  const legacy = Array.isArray(metadata.related)
    ? metadata.related.filter((value): value is string => typeof value === "string")
    : [];
  const typed = Array.isArray(metadata.relations)
    ? metadata.relations
        .filter(isRecord)
        .map((relation) => relation.target)
        .filter((value): value is string => typeof value === "string")
    : [];
  return [...legacy, ...typed];
}

function hasNonEmptySection(source: string, heading: string): boolean {
  const match = new RegExp(`^## ${heading}\\s*$\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "mu").exec(source);
  return match !== null && match[1]!.trim().length > 0;
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

async function jsonFiles(path: string): Promise<string[]> {
  return (await readdir(path, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => join(path, entry.name))
    .sort();
}

async function renderedInitConfig(): Promise<unknown> {
  const path = join(WORKSPACE_ROOT, "packages/cli/templates/workspace/map.config.json");
  const values: Readonly<Record<string, unknown>> = {
    schemaVersion: 4,
    projectName: "schema-fixture",
    createdAt: "2026-09-13T08:00:00.000Z",
    languages: ["typescript"],
    analyzers: ["typescript"],
    include: ["src/**"],
    exclude: ["**/node_modules/**"],
    targets: { claude: { output: "CLAUDE.md" }, agents: { output: "AGENTS.md" } },
    agents: ["claude", "codex"],
    profiles: ["webapp"],
  };
  let source = await readFile(path, "utf8");
  for (const [key, value] of Object.entries(values)) {
    source = source.replaceAll(`{{${key}}}`, JSON.stringify(value));
  }
  return JSON.parse(source);
}

function display(path: string): string {
  return relative(WORKSPACE_ROOT, path);
}

function withRemediation(error: string): string {
  return `${error}; update that field to match the linked schema guide or prefix experimental metadata with 'x-'`;
}
