/**
 * Resource types. Adding a type means adding one row here; loading, validation, search,
 * installation, the API, and the website read this table.
 */

export interface ResourceTypeInfo {
  readonly type: string;
  readonly label: string;
  readonly plural: string;
  /** Directory under `.map/` that holds resources of this type. */
  readonly dir: string;
  /** Other directory names that are read but never written. */
  readonly alsoReads: readonly string[];
  readonly entrypoint: string;
  /**
   * True when agents follow the content as instructions. Installing such a resource with
   * high-severity findings requires explicit approval.
   */
  readonly instructs: boolean;
}

const row = (type: string, label: string, plural: string, dir: string, entrypoint: string, instructs: boolean, alsoReads: string[] = []): ResourceTypeInfo =>
  ({ type, label, plural, dir, alsoReads, entrypoint, instructs });

export const RESOURCE_TYPES: readonly ResourceTypeInfo[] = [
  row("skill", "Skill", "Skills", "skills", "SKILL.md", true),
  row("pattern", "Pattern", "Patterns", "patterns", "README.md", false),
  row("workflow", "Workflow", "Workflows", "workflows", "README.md", true),
  row("knowledge", "Knowledge", "Knowledge", "knowledge", "README.md", false),
  row("tool", "Tool", "Tools", "tools", "README.md", true),
  row("policy", "Policy", "Policies", "policies", "README.md", true),
  // `evals` is the directory MAP workspaces already use.
  row("evaluation", "Evaluation", "Evaluations", "evals", "README.md", false, ["evaluations"]),
  row("specification", "Specification", "Specifications", "specifications", "README.md", false),
  row("reference", "Reference implementation", "Reference implementations", "references", "README.md", false),
];

export function typeInfo(type: string): ResourceTypeInfo | undefined {
  return RESOURCE_TYPES.find((entry) => entry.type === type);
}

/** Accepts singular, plural, and directory names: `skill`, `skills`. */
export function normalizeType(value: string): string | undefined {
  const text = value.toLowerCase();
  return RESOURCE_TYPES.find((entry) => entry.type === text || entry.dir === text || entry.plural.toLowerCase() === text)?.type;
}
