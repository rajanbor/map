/**
 * Automated verification checks (ADR-0011).
 *
 * Each check reports what it found. "review" means a person must look at it; no check can
 * grant verification. Checks that need a person or were not performed are listed as
 * `not-run`, so a report never implies more than was done. Content is only read.
 */

import type { AuditReport, Finding } from "./audit.ts";
import { auditContent } from "./audit.ts";
import type { Resource } from "./resource.ts";
import { publicationErrors } from "./resource.ts";
import { satisfies } from "./semver.ts";
import type { Taxonomy } from "./taxonomy.ts";
import { resolveCategory } from "./taxonomy.ts";

export const POLICY_VERSION = "1";

export type CheckStatus = "pass" | "review" | "fail" | "not-run";

export interface CheckResult {
  readonly id: string;
  readonly title: string;
  readonly status: CheckStatus;
  readonly method: "automated" | "human";
  readonly detail?: string;
  /** Reviewer's note explaining why a "review" result is acceptable. */
  readonly acknowledged?: string;
}

export interface CheckContext {
  readonly taxonomy: Taxonomy;
  /** Published, non-revoked versions of a reference. Empty when it does not exist. */
  readonly versionsOf: (ref: string) => readonly string[];
  /** Digest of an existing release of this exact version, if any. */
  readonly existingIntegrity?: string;
  /** Other resources with identical content. */
  readonly duplicates?: readonly string[];
}

/** Licenses the registry accepts without a closer look. Others need review. */
export const KNOWN_LICENSES = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "Unlicense", "CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0", "MPL-2.0", "GPL-2.0-only", "GPL-2.0-or-later", "GPL-3.0-only", "GPL-3.0-or-later", "LGPL-3.0-only", "LGPL-3.0-or-later", "AGPL-3.0-only", "AGPL-3.0-or-later"]);

const RULE_CHECKS: ReadonlyArray<{ readonly id: string; readonly title: string; readonly rules: readonly string[] }> = [
  { id: "prompt-injection", title: "Prompt injection phrasing", rules: ["prompt-injection"] },
  { id: "hidden-instructions", title: "Hidden instructions", rules: ["hidden-unicode", "hidden-comment"] },
  { id: "dangerous-execution", title: "Dangerous commands", rules: ["pipe-to-shell", "encoded-execution", "destructive-command", "privilege-escalation", "persistence"] },
  { id: "credential-collection", title: "Credential access or collection", rules: ["credential-access", "credential-request"] },
  { id: "data-exfiltration", title: "Data sent to external services", rules: ["secret-exfiltration", "external-upload"] },
  { id: "tool-permissions", title: "Tool permissions", rules: ["allowed-tools"] },
];

export function auditResource(resource: Resource): AuditReport {
  return auditContent(
    { name: resource.ref, errors: [] },
    resource.files.map((file) => ({ entry: { path: file.path, kind: file.executable ? "executable" : "file", size: file.content.length }, content: file.content })),
  );
}

export function runChecks(resource: Resource, context: CheckContext): CheckResult[] {
  const { manifest } = resource;
  const results: CheckResult[] = [];
  const add = (id: string, title: string, status: CheckStatus, detail?: string) =>
    results.push({ id, title, status, method: "automated", ...(detail !== undefined ? { detail } : {}) });

  add("schema", "Resource schema", "pass", `valid ${resource.form} source`);

  const unknown = manifest.categories.filter((category) => resolveCategory(context.taxonomy, category) === undefined);
  const metadata = [...publicationErrors(manifest), ...unknown.map((category) => `unknown category '${category}'`)];
  add("metadata", "Required metadata", metadata.length > 0 ? "fail" : "pass", metadata.join("; ") || undefined);

  add("license", "License", manifest.license === undefined ? "fail" : KNOWN_LICENSES.has(manifest.license) ? "pass" : "review", manifest.license ?? "no license declared");
  add("integrity", "File integrity", "pass", resource.integrity);

  const missing = manifest.dependencies.filter((dependency) => !context.versionsOf(dependency.ref).some((version) => satisfies(version, dependency.range)));
  add("dependencies", "Dependencies", missing.length > 0 ? "fail" : "pass", missing.length > 0 ? `not published: ${missing.map((d) => `${d.ref}@${d.range}`).join(", ")}` : `${manifest.dependencies.length} declared`);

  if (context.existingIntegrity !== undefined && context.existingIntegrity !== resource.integrity) add("conflicts", "Resource conflicts", "fail", `version ${manifest.version} is already published with different content`);
  else if ((context.duplicates ?? []).length > 0) add("conflicts", "Resource conflicts", "review", `same content as ${context.duplicates!.join(", ")}`);
  else add("conflicts", "Resource conflicts", "pass");

  const audit = auditResource(resource);
  const blocked = audit.findings.filter((finding) => finding.severity === "block");
  add("file-safety", "File safety", blocked.length > 0 ? "fail" : "pass", blocked.length > 0 ? describe(blocked) : `${resource.files.length} file(s)`);
  for (const check of RULE_CHECKS) {
    const findings = audit.findings.filter((finding) => check.rules.includes(finding.rule) && finding.severity !== "info");
    add(check.id, check.title, findings.length > 0 ? "review" : "pass", findings.length > 0 ? describe(findings) : undefined);
  }
  const { scripts, network } = audit.capabilities;
  add("scripts", "Bundled scripts", scripts.length > 0 ? "review" : "pass", scripts.length > 0 ? scripts.join(", ") : "none");
  add("network", "Network requests in scripts", network.length > 0 ? "review" : "pass", network.length > 0 ? network.slice(0, 10).join(", ") : "none found");
  add("compatibility", "Compatibility statement", manifest.compatibility !== undefined ? "review" : "pass", manifest.compatibility ?? "none declared");

  results.push(
    { id: "functional-quality", title: "Functional quality", status: "not-run", method: "human", detail: "requires a reviewer" },
    { id: "security-review", title: "Security review", status: "not-run", method: "human", detail: "requires a reviewer" },
  );
  return results;
}

export interface ReviewInput {
  /** Reviewer's description of how the resource was evaluated. */
  readonly functionalNotes: string;
  readonly securityNotes: string;
  /** Notes for results that need review, keyed by check id. */
  readonly acknowledgements: Readonly<Record<string, string>>;
}

/**
 * Combine automated results with a human review. Throws unless every requirement for
 * verification is met, so an incomplete review can never be signed.
 */
export function completeReview(checks: readonly CheckResult[], review: ReviewInput): CheckResult[] {
  const problems: string[] = [];
  const notes: Record<string, string> = { "functional-quality": review.functionalNotes.trim(), "security-review": review.securityNotes.trim() };
  const completed = checks.map((check): CheckResult => {
    if (check.status === "fail") problems.push(`check '${check.id}' failed`);
    if (check.method === "human") {
      const note = notes[check.id] ?? "";
      if (note.length < 10) problems.push(`'${check.id}' needs a note of at least 10 characters`);
      return { id: check.id, title: check.title, status: "pass", method: "human", detail: note };
    }
    if (check.status !== "review") return check;
    const acknowledged = review.acknowledgements[check.id]?.trim() ?? "";
    if (acknowledged === "") problems.push(`'${check.id}' needs an acknowledgement`);
    return { ...check, acknowledged };
  });
  if (problems.length > 0) throw new Error(`verification is not complete: ${problems.join("; ")}`);
  return completed;
}

function describe(findings: readonly Finding[]): string {
  const shown = findings.slice(0, 5).map((finding) => `${finding.file}${finding.line !== undefined ? `:${finding.line}` : ""} ${finding.message}`);
  return shown.join("; ") + (findings.length > 5 ? `; and ${findings.length - 5} more` : "");
}
