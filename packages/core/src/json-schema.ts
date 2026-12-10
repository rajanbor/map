/**
 * A small JSON Schema (draft 2020-12) validator covering the keywords MAP's published
 * schemas use. Validation code reads the same files that are published as contracts, so
 * the two cannot drift. Patterns come only from schemas in this repository, never from
 * validated input.
 */

export type JsonSchema = boolean | Record<string, unknown>;

/** Resolves a `$ref` to another schema file. */
export type SchemaResolver = (resource: string) => JsonSchema | undefined;

export function validateJson(value: unknown, schema: JsonSchema, resolve: SchemaResolver = () => undefined): string[] {
  return check(value, schema, isRecord(schema) ? schema : {}, "$", resolve);
}

function check(value: unknown, schema: JsonSchema, root: Record<string, unknown>, path: string, resolve: SchemaResolver): string[] {
  if (schema === true) return [];
  if (schema === false) return [`${path} is not allowed`];

  const reference = schema["$ref"];
  if (typeof reference === "string") {
    const target = dereference(reference, root, resolve);
    return check(value, target.schema, target.root, path, resolve);
  }

  const errors: string[] = [];
  const recurse = (candidate: unknown) => check(value, candidate as JsonSchema, root, path, resolve);
  if (Array.isArray(schema["allOf"])) for (const candidate of schema["allOf"]) errors.push(...recurse(candidate));
  if (schema["if"] !== undefined) {
    const branch = recurse(schema["if"]).length === 0 ? schema["then"] : schema["else"];
    if (branch !== undefined) errors.push(...recurse(branch));
  }
  for (const keyword of ["anyOf", "oneOf"] as const) {
    const candidates = schema[keyword];
    if (!Array.isArray(candidates)) continue;
    const matches = candidates.filter((candidate) => recurse(candidate).length === 0).length;
    if (keyword === "anyOf" ? matches === 0 : matches !== 1) {
      errors.push(`${path} must match ${keyword === "anyOf" ? "at least" : "exactly"} one allowed shape`);
    }
  }
  if (schema["const"] !== undefined && !deepEqual(value, schema["const"])) {
    errors.push(`${path} must equal ${JSON.stringify(schema["const"])}`);
  }
  if (Array.isArray(schema["enum"]) && !schema["enum"].some((item) => deepEqual(value, item))) {
    errors.push(`${path} must be one of ${schema["enum"].map(String).join(", ")}`);
  }

  const expected = schema["type"];
  if (typeof expected === "string" && !matchesType(value, expected)) {
    errors.push(`${path} must be ${expected}`);
    return errors;
  }
  if (typeof value === "string") checkString(value, schema, path, errors);
  if (typeof value === "number") checkNumber(value, schema, path, errors);
  if (Array.isArray(value)) checkArray(value, schema, root, path, errors, resolve);
  if (isRecord(value)) checkObject(value, schema, root, path, errors, resolve);
  return errors;
}

function checkString(value: string, schema: Record<string, unknown>, path: string, errors: string[]): void {
  const { minLength, maxLength, pattern } = schema;
  if (typeof minLength === "number" && value.length < minLength) errors.push(`${path} must contain at least ${minLength} character(s)`);
  if (typeof maxLength === "number" && value.length > maxLength) {
    errors.push(`${path} must contain at most ${maxLength} characters`);
    return;
  }
  if (typeof pattern === "string" && !new RegExp(pattern, "u").test(value)) errors.push(`${path} must match ${pattern}`);
  if (schema["format"] === "date-time" && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) {
    errors.push(`${path} must be an RFC 3339 UTC timestamp`);
  }
}

function checkNumber(value: number, schema: Record<string, unknown>, path: string, errors: string[]): void {
  if (typeof schema["minimum"] === "number" && value < schema["minimum"]) errors.push(`${path} must be >= ${schema["minimum"]}`);
  if (typeof schema["maximum"] === "number" && value > schema["maximum"]) errors.push(`${path} must be <= ${schema["maximum"]}`);
}

function checkArray(value: unknown[], schema: Record<string, unknown>, root: Record<string, unknown>, path: string, errors: string[], resolve: SchemaResolver): void {
  if (typeof schema["minItems"] === "number" && value.length < schema["minItems"]) errors.push(`${path} must contain at least ${schema["minItems"]} item(s)`);
  if (typeof schema["maxItems"] === "number" && value.length > schema["maxItems"]) {
    errors.push(`${path} must contain at most ${schema["maxItems"]} items`);
    return;
  }
  if (schema["uniqueItems"] === true && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) {
    errors.push(`${path} must contain unique items`);
  }
  if (schema["items"] !== undefined) {
    value.forEach((item, index) => errors.push(...check(item, schema["items"] as JsonSchema, root, `${path}[${index}]`, resolve)));
  }
}

function checkObject(value: Record<string, unknown>, schema: Record<string, unknown>, root: Record<string, unknown>, path: string, errors: string[], resolve: SchemaResolver): void {
  if (typeof schema["minProperties"] === "number" && Object.keys(value).length < schema["minProperties"]) {
    errors.push(`${path} must contain at least ${schema["minProperties"]} field(s)`);
  }
  for (const key of Array.isArray(schema["required"]) ? schema["required"] : []) {
    if (typeof key === "string" && !Object.hasOwn(value, key)) errors.push(`${path}.${key} is required`);
  }
  const properties = isRecord(schema["properties"]) ? schema["properties"] : {};
  const patterns = isRecord(schema["patternProperties"]) ? Object.entries(schema["patternProperties"]) : [];
  for (const [key, item] of Object.entries(value)) {
    if (Object.hasOwn(properties, key)) {
      errors.push(...check(item, properties[key] as JsonSchema, root, `${path}.${key}`, resolve));
      continue;
    }
    const matching = patterns.filter(([pattern]) => new RegExp(pattern, "u").test(key));
    for (const [, candidate] of matching) errors.push(...check(item, candidate as JsonSchema, root, `${path}.${key}`, resolve));
    if (matching.length === 0 && schema["additionalProperties"] === false) errors.push(`${path}.${key} is not allowed`);
  }
}

function dereference(reference: string, root: Record<string, unknown>, resolve: SchemaResolver): { schema: JsonSchema; root: Record<string, unknown> } {
  const [resource = "", fragment = ""] = reference.split("#", 2);
  const document = resource === "" ? root : resolve(resource);
  if (document === undefined) throw new Error(`unresolved schema resource: ${resource}`);
  // References inside another file resolve against that file.
  const nextRoot = isRecord(document) ? document : root;
  let current: unknown = document;
  if (fragment !== "" && !fragment.startsWith("/")) throw new Error(`unsupported schema reference: ${reference}`);
  for (const encoded of fragment === "" ? [] : fragment.slice(1).split("/")) {
    const key = encoded.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!isRecord(current) || !Object.hasOwn(current, key)) throw new Error(`unresolved schema reference: ${reference}`);
    current = current[key];
  }
  if (typeof current !== "boolean" && !isRecord(current)) throw new Error(`schema reference is not a schema: ${reference}`);
  return { schema: current, root: nextRoot };
}

function matchesType(value: unknown, type: string): boolean {
  if (type === "object") return isRecord(value);
  if (type === "array") return Array.isArray(value);
  if (type === "integer") return typeof value === "number" && Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "null") return value === null;
  return typeof value === type;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
