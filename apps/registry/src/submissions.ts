/**
 * Submissions and moderation. Every interface (form, API, CLI) goes through `submit`.
 *
 *   submitted -> schema, metadata, and security checks -> in-review
 *   in-review -> published (through approved) | changes-requested | rejected
 *   published -> quarantined | revoked, and separately: verified, deprecated
 *
 * Content that fails the schema is refused with its errors. Submitted content is data: it
 * is parsed and scanned, and never executed, imported, or rendered as HTML.
 */

import { randomUUID } from "node:crypto";
import type { Attribution, CheckResult, Release, ReleaseFile, Resource, ResourceFile, ReviewInput } from "@missing-ai-patterns/core";
import { POLICY_VERSION, buildResource, completeReview, createRelease, decodeFile, encodeFile, isVersion, normalizeType, runChecks, signRecord, typeInfo } from "@missing-ai-patterns/core";
import type { Account } from "./auth.ts";
import { hashToken, newToken } from "./auth.ts";
import type { Config } from "./config.ts";
import type { Database, Row } from "./db.ts";
import { IMPORT_LIMITS, importRepository, parseRepositoryUrl } from "./github.ts";
import { HttpError, notFound } from "./http.ts";
import type { Registry } from "./registry.ts";

export type SubmissionState = "in-review" | "changes-requested" | "rejected" | "approved" | "published";

export interface Submission {
  readonly id: string;
  readonly ref: string;
  readonly version: string;
  readonly integrity: string;
  readonly state: SubmissionState;
  readonly attribution: Attribution;
  readonly accountId?: number;
  readonly checks: readonly CheckResult[];
  readonly files: readonly ReleaseFile[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface Event {
  readonly action: string;
  readonly actor: string;
  readonly note: string;
  readonly at: string;
  readonly version?: string;
}

/** Last id segments that would collide with API routes. */
const RESERVED_SLUGS = new Set(["versions", "verification", "votes", "reports"]);
/** Display names that could be read as an official or verified source. */
const RESERVED_NAMES = /\b(?:map|missing ai patterns|official|verified|moderator|admin(?:istrator)?|maintainer|github|anonymous)\b/i;
const MAX_PENDING = 500;

const invalid = (message: string, details: readonly string[] = []) => new HttpError(422, "invalid_submission", message, details);

export class Submissions {
  private readonly config: Config;
  private readonly db: Database;
  private readonly registry: Registry;
  private readonly fetch: typeof globalThis.fetch;

  constructor(config: Config, db: Database, registry: Registry, fetch: typeof globalThis.fetch) {
    this.config = config;
    this.db = db;
    this.registry = registry;
    this.fetch = fetch;
  }

  // --- submitting ---------------------------------------------------------------

  /** Returns the submission and a secret token that gives access to its status page. */
  async submit(input: Record<string, unknown>, account: Account | undefined): Promise<{ readonly submission: Submission; readonly token: string }> {
    if (input["rightsConfirmed"] !== true) throw invalid("Confirm that you may publish this content under the stated license");
    const attribution = this.attribution(input["attribution"], account);
    const { type, id, files } = await this.files(input);
    if (RESERVED_SLUGS.has(id.split("/").at(-1)!)) throw invalid(`'${id}' is a reserved name`);

    const { resource, errors } = buildResource(type, id, files);
    if (resource === undefined || errors.length > 0) throw invalid("The resource is not valid", errors);
    const { version } = resource.manifest;
    const checks = this.check(resource, account);
    const failed = checks.filter((check) => check.status === "fail");
    if (failed.length > 0) throw invalid("The submission cannot be accepted yet", failed.map((check) => `${check.title}: ${check.detail ?? "failed"}`));

    const existing = this.db.get("SELECT id FROM submissions WHERE ref = ? AND version = ? AND integrity = ? AND state = 'in-review'", resource.ref, version, resource.integrity);
    if (existing !== undefined) throw new HttpError(409, "duplicate", "The same content is already waiting for review");
    if (Number(this.db.get("SELECT COUNT(*) AS count FROM submissions WHERE state = 'in-review'")!["count"]) >= MAX_PENDING) throw new HttpError(503, "queue_full", "The review queue is full. Try again later.");

    const token = newToken();
    const submissionId = randomUUID();
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.run(
        "INSERT INTO submissions (id, token_hash, ref, version, integrity, state, files, attribution, account_id, checks, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'in-review', ?, ?, ?, ?, ?, ?)",
        submissionId, hashToken(token), resource.ref, version, resource.integrity, JSON.stringify(resource.files.map(encodeFile)), JSON.stringify(attribution), account?.id ?? null, JSON.stringify(checks), now, now,
      );
      this.record(resource.ref, version, "submitted", "submitter", "", submissionId);
    });
    return { submission: this.get(submissionId), token };
  }

  /** GitHub attribution comes only from the signed-in session, never from the request. */
  private attribution(input: unknown, account: Account | undefined): Attribution {
    const request = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
    const mode = request["mode"] ?? "anonymous";
    if (mode === "anonymous") return { mode: "anonymous" };
    if (mode === "github") {
      if (account === undefined) throw new HttpError(401, "sign_in_required", "Sign in with GitHub to use your GitHub identity");
      return { mode: "github", name: account.login, url: `https://github.com/${account.login}` };
    }
    if (mode !== "name") throw invalid("Attribution must be anonymous, name, or github");
    const name = typeof request["name"] === "string" ? request["name"].normalize("NFKC").replace(/\s+/g, " ").trim() : "";
    if (name.length < 2 || name.length > 60) throw invalid("The display name must have 2 to 60 characters");
    if (/[\p{C}<>]/u.test(name)) throw invalid("The display name contains characters that are not allowed");
    if (RESERVED_NAMES.test(name)) throw invalid("That display name could be mistaken for an official source. Choose another one.");
    if (name.startsWith("@") || /github\.com|https?:/i.test(name)) throw invalid("A display name cannot be a GitHub handle or a link. Sign in to use your GitHub identity.");
    return { mode: "name", name };
  }

  private async files(input: Record<string, unknown>): Promise<{ readonly type: string; readonly id: string; readonly files: readonly ResourceFile[] }> {
    const text = (key: string) => (typeof input[key] === "string" ? (input[key] as string).trim() : "");
    const type = normalizeType(text("type"));
    if (type === undefined) throw invalid("Choose a resource type");

    if (text("repository") !== "") {
      const location = parseRepositoryUrl(text("repository"));
      const { files } = await importRepository(location, { fetch: this.fetch, ...(this.config.githubToken !== undefined ? { token: this.config.githubToken } : {}) });
      const segments = location.path === "" ? [location.repo] : location.path.split("/");
      const id = text("id") !== "" ? text("id") : type === "pattern" ? segments.slice(-2).join("/") : segments.at(-1)!;
      return { type, id: id.toLowerCase(), files };
    }

    if (Array.isArray(input["files"])) {
      const entries = input["files"] as unknown[];
      if (entries.length === 0 || entries.length > IMPORT_LIMITS.files) throw invalid(`Send between 1 and ${IMPORT_LIMITS.files} files`);
      const files = entries.map((entry) => {
        const file = (entry ?? {}) as Partial<ReleaseFile>;
        if (typeof file.path !== "string" || typeof file.content !== "string" || (file.encoding !== "utf8" && file.encoding !== "base64")) throw invalid("Each file needs a path, encoding (utf8 or base64), and content");
        return decodeFile({ path: file.path, encoding: file.encoding, content: file.content, ...(file.executable === true ? { executable: true as const } : {}) });
      });
      if (files.reduce((sum, file) => sum + file.content.length, 0) > IMPORT_LIMITS.bytes) throw invalid(`The files are larger than ${IMPORT_LIMITS.bytes / 1024} KB in total`);
      return { type, id: text("id"), files };
    }
    return { type, ...fromForm(type, text) };
  }

  /** Automated checks, plus ownership of the name being published. */
  private check(resource: Resource, account: Account | undefined, submissionId?: string): CheckResult[] {
    const { ref } = resource;
    const { version } = resource.manifest;
    const published = this.registry.allVersions(ref).find((entry) => entry.version === version);
    const duplicates = this.registry.reader.index.releases.filter((entry) => entry.ref !== ref && entry.integrity === resource.integrity).map((entry) => entry.ref);
    const results = runChecks(resource, {
      taxonomy: this.registry.taxonomy,
      versionsOf: (dependency) => this.registry.reader.versions(dependency).map((entry) => entry.version).filter((candidate) => !this.registry.reader.isRevoked(dependency, candidate)),
      ...(published !== undefined ? { existingIntegrity: published.integrity } : {}),
      duplicates,
    });
    const ownership = (status: CheckResult["status"], detail: string): CheckResult => ({ id: "ownership", title: "Name ownership", status, method: "automated", detail });
    const owners = this.db.all("SELECT account_id FROM submissions WHERE ref = ? AND state IN ('published', 'approved') AND id IS NOT ?", ref, submissionId ?? null);
    const owner = owners.find((row) => row["account_id"] !== null);
    let result: CheckResult;
    if (this.registry.isCurated(ref)) result = ownership("fail", `${ref} belongs to the curated registry; propose changes in its repository`);
    else if (published !== undefined) result = ownership("fail", `version ${version} is already published; raise the version`);
    else if (owner !== undefined && owner["account_id"] !== account?.id) result = ownership("fail", `${ref} belongs to another account`);
    else if (owners.length > 0 && owner === undefined) result = ownership("review", "earlier versions were published without an account, so authorship cannot be confirmed");
    else result = ownership("pass", owner !== undefined ? "same account as earlier versions" : "new name");
    return [...results.slice(0, -2), result, ...results.slice(-2)];
  }

  // --- reading ------------------------------------------------------------------

  get(id: string): Submission {
    const row = this.db.get("SELECT * FROM submissions WHERE id = ?", id);
    if (row === undefined) throw notFound("Submission not found");
    return toSubmission(row);
  }

  byToken(token: string): Submission | undefined {
    const row = this.db.get("SELECT * FROM submissions WHERE token_hash = ?", hashToken(token));
    return row === undefined ? undefined : toSubmission(row);
  }

  ofAccount(accountId: number): Submission[] {
    return this.db.all("SELECT * FROM submissions WHERE account_id = ? ORDER BY created_at DESC LIMIT 100", accountId).map(toSubmission);
  }

  inState(state: SubmissionState): Submission[] {
    return this.db.all("SELECT * FROM submissions WHERE state = ? ORDER BY created_at LIMIT 200", state).map(toSubmission);
  }

  events(where: { readonly submissionId: string } | { readonly ref: string }): Event[] {
    const rows = "ref" in where ? this.db.all("SELECT * FROM events WHERE ref = ? ORDER BY id", where.ref) : this.db.all("SELECT * FROM events WHERE submission_id = ? ORDER BY id", where.submissionId);
    return rows.map((row) => ({ action: String(row["action"]), actor: String(row["actor"]), note: String(row["note"]), at: String(row["at"]), ...(row["version"] !== null ? { version: String(row["version"]) } : {}) }));
  }

  // --- moderation ---------------------------------------------------------------

  decide(id: string, decision: "changes-requested" | "rejected", note: string, moderator: Account): void {
    assertModerator(moderator);
    if (note.trim().length < 5) throw invalid("Explain the decision so the author knows what to change");
    const submission = this.get(id);
    this.db.transaction(() => {
      this.move(id, "in-review", decision);
      this.record(submission.ref, submission.version, decision, moderator.login, note.trim(), id);
    });
  }

  /**
   * Publish a submission. Checks run again, because the registry may have changed since it
   * was submitted. Publication does not verify anything.
   */
  async publish(id: string, note: string, moderator: Account): Promise<void> {
    assertModerator(moderator);
    const submission = this.get(id);
    const resource = rebuild(submission);
    const account = submission.accountId === undefined ? undefined : ({ id: submission.accountId } as Account);
    const failed = this.check(resource, account, id).filter((check) => check.status === "fail");
    if (failed.length > 0) throw invalid("The submission can no longer be published", failed.map((check) => `${check.title}: ${check.detail ?? "failed"}`));
    this.db.transaction(() => {
      this.move(id, "in-review", "approved");
      this.record(submission.ref, submission.version, "approved", moderator.login, note.trim(), id);
    });
    await this.finish(this.get(id));
  }

  /** The release file is written before the index. Safe to repeat after a crash. */
  private async finish(submission: Submission): Promise<void> {
    const release: Release = createRelease(rebuild(submission), { publishedAt: submission.updatedAt, origin: "community", attribution: submission.attribution });
    await this.registry.publish(release);
    this.db.transaction(() => {
      this.move(submission.id, "approved", "published");
      this.record(submission.ref, submission.version, "published", "registry", "", submission.id);
    });
  }

  /** Complete publications that were interrupted after approval. */
  async resume(): Promise<void> {
    for (const submission of this.inState("approved")) await this.finish(submission);
  }

  private move(id: string, from: SubmissionState, to: SubmissionState): void {
    const changed = this.db.run("UPDATE submissions SET state = ?, updated_at = ? WHERE id = ? AND state = ?", to, new Date().toISOString(), id, from);
    if (changed !== 1) throw new HttpError(409, "invalid_state", `The submission is no longer '${from}'`);
  }

  /** Issue a signed record for one published version, after a complete human review. */
  async verify(ref: string, version: string, review: ReviewInput, moderator: Account): Promise<void> {
    assertModerator(moderator);
    const { signing } = this.config;
    if (signing === undefined) throw new HttpError(503, "signing_unavailable", "This server has no signing key, so it cannot verify resources");
    const loaded = await this.registry.read(ref, version);
    if (loaded === undefined) throw notFound(`${ref}@${version} is not published`);
    const author = this.db.get("SELECT account_id FROM submissions WHERE ref = ? AND version = ? AND state = 'published'", ref, version)?.["account_id"];
    if (author === moderator.id) throw new HttpError(403, "self_review", "You cannot verify a resource that you submitted");
    const checks = this.checksFor(loaded.resource);
    let completed: CheckResult[];
    try {
      completed = completeReview(checks, review);
    } catch (error) {
      throw invalid(error instanceof Error ? error.message : String(error));
    }
    const record = signRecord({
      schemaVersion: 1,
      kind: "map.verification-record",
      ref,
      version,
      integrity: loaded.release.integrity,
      policyVersion: POLICY_VERSION,
      checks: completed,
      decision: "approved",
      reviewedAt: new Date().toISOString(),
      reviewer: moderator.login,
      registry: this.config.baseUrl.origin,
    }, signing.privateKeyPem);
    this.db.transaction(() => {
      this.db.run("INSERT INTO verifications (ref, version, record) VALUES (?, ?, ?) ON CONFLICT (ref, version) DO UPDATE SET record = excluded.record", ref, version, JSON.stringify(record));
      this.record(ref, version, "verified", moderator.login, "");
    });
    this.registry.reindex();
  }

  /** Automated results for published content, shown when no verification record exists. */
  checksFor(resource: Resource): CheckResult[] {
    return runChecks(resource, {
      taxonomy: this.registry.taxonomy,
      versionsOf: (dependency) => this.registry.reader.versions(dependency).map((entry) => entry.version),
      duplicates: [],
    });
  }

  /**
   * quarantine: hide a version while it is investigated. revoke: permanently withdraw it and
   * publish the reason, so installed copies are reported. restore: end a quarantine.
   */
  flag(ref: string, version: string, action: "quarantine" | "revoke" | "restore", reason: string, moderator: Account): void {
    assertModerator(moderator);
    if (!this.registry.allVersions(ref).some((entry) => entry.version === version)) throw notFound(`${ref}@${version} is not published`);
    if (action !== "restore" && reason.trim().length < 5) throw invalid("Give a reason. It is shown to people who installed this version.");
    const current = this.db.get("SELECT status FROM version_flags WHERE ref = ? AND version = ?", ref, version)?.["status"];
    if (current === "revoked") throw new HttpError(409, "invalid_state", "A revocation is permanent. Publish a new version instead.");
    if (action === "restore" && current !== "quarantined") throw new HttpError(409, "invalid_state", "The version is not quarantined");
    this.db.transaction(() => {
      if (action === "restore") this.db.run("DELETE FROM version_flags WHERE ref = ? AND version = ?", ref, version);
      else this.db.run("INSERT INTO version_flags (ref, version, status, reason, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (ref, version) DO UPDATE SET status = excluded.status, reason = excluded.reason, at = excluded.at", ref, version, action === "revoke" ? "revoked" : "quarantined", reason.trim(), new Date().toISOString());
      this.record(ref, version, action, moderator.login, reason.trim());
    });
    this.registry.reindex();
  }

  deprecate(ref: string, reason: string, moderator: Account): void {
    assertModerator(moderator);
    if (this.registry.allVersions(ref).length === 0) throw notFound(`${ref} is not published`);
    this.db.transaction(() => {
      if (reason.trim() === "") this.db.run("DELETE FROM deprecations WHERE ref = ?", ref);
      else this.db.run("INSERT INTO deprecations (ref, reason, at) VALUES (?, ?, ?) ON CONFLICT (ref) DO UPDATE SET reason = excluded.reason", ref, reason.trim(), new Date().toISOString());
      this.record(ref, null, reason.trim() === "" ? "undeprecated" : "deprecated", moderator.login, reason.trim());
    });
    this.registry.reindex();
  }

  flags(ref: string): Array<{ readonly version: string; readonly status: string; readonly reason: string }> {
    return this.db.all("SELECT version, status, reason FROM version_flags WHERE ref = ?", ref).map((row) => ({ version: String(row["version"]), status: String(row["status"]), reason: String(row["reason"]) }));
  }

  deprecation(ref: string): string | undefined {
    const row = this.db.get("SELECT reason FROM deprecations WHERE ref = ?", ref);
    return row === undefined ? undefined : String(row["reason"]);
  }

  private record(ref: string, version: string | null, action: string, actor: string, note: string, submissionId?: string): void {
    this.db.run("INSERT INTO events (submission_id, ref, version, action, actor, note, at) VALUES (?, ?, ?, ?, ?, ?, ?)", submissionId ?? null, ref, version, action, actor, note, new Date().toISOString());
  }
}

function assertModerator(account: Account): void {
  if (!account.moderator) throw new HttpError(403, "forbidden", "Only moderators can do this");
}

function toSubmission(row: Row): Submission {
  return {
    id: String(row["id"]),
    ref: String(row["ref"]),
    version: String(row["version"]),
    integrity: String(row["integrity"]),
    state: String(row["state"]) as SubmissionState,
    attribution: JSON.parse(String(row["attribution"])) as Attribution,
    ...(row["account_id"] !== null ? { accountId: Number(row["account_id"]) } : {}),
    checks: JSON.parse(String(row["checks"])) as CheckResult[],
    files: JSON.parse(String(row["files"])) as ReleaseFile[],
    createdAt: String(row["created_at"]),
    updatedAt: String(row["updated_at"]),
  };
}

function rebuild(submission: Submission): Resource {
  const slash = submission.ref.indexOf("/");
  const { resource, errors } = buildResource(submission.ref.slice(0, slash), submission.ref.slice(slash + 1), submission.files.map(decodeFile));
  if (resource === undefined || errors.length > 0 || resource.integrity !== submission.integrity) throw new Error(`submission ${submission.id} does not match its recorded content`);
  return resource;
}

/** Build the smallest valid resource from the form fields. */
function fromForm(type: string, text: (key: string) => string): { readonly id: string; readonly files: readonly ResourceFile[] } {
  const missing = [["name", "a name"], ["category", "a category"], ["description", "a description"], ["license", "a license"], ["content", "the content or a repository URL"]].filter(([key]) => text(key!) === "").map(([, label]) => `Add ${label}`);
  if (missing.length > 0) throw invalid("Some fields are missing", missing);
  const name = text("name");
  const slug = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const id = text("id") !== "" ? text("id") : slug;
  if (id === "") throw invalid("The name needs at least one letter or digit from a to z");
  if (type === "pattern" && !id.includes("/")) throw invalid("A pattern id includes its category, for example retrieval/chunking. Set the id under More options.");
  const version = text("version") !== "" ? text("version") : "1.0.0";
  if (!isVersion(version)) throw invalid("The version must look like 1.0.0");
  const tags = text("tags").split(",").map((tag) => tag.trim().toLowerCase().replace(/\s+/g, "-")).filter((tag) => tag !== "");
  const body = text("content").replaceAll("\r\n", "\n");
  if (body.startsWith("---\n")) throw invalid("The content starts with its own metadata block. Remove the block, or use Upload files to submit the file as it is.");

  // JSON strings are valid YAML, which keeps every value on one line and fully quoted.
  const quote = (value: string) => JSON.stringify(value.replace(/\s+/g, " "));
  const file = (path: string, content: string): ResourceFile => ({ path, content: Buffer.from(content), executable: false });
  const entrypoint = typeInfo(type)!.entrypoint;
  if (type === "skill") {
    const metadata = [`  title: ${quote(name)}`, `  version: ${quote(version)}`, `  category: ${quote(text("category"))}`, ...(tags.length > 0 ? [`  tags: ${quote(tags.join(", "))}`] : [])];
    return { id, files: [file(entrypoint, ["---", `name: ${id}`, `description: ${quote(text("description"))}`, `license: ${quote(text("license"))}`, "metadata:", ...metadata, "---", "", body, ""].join("\n"))] };
  }
  const manifest = [`type: ${type}`, `name: ${quote(name)}`, `description: ${quote(text("description"))}`, `version: ${version}`, `license: ${quote(text("license"))}`, "categories:", `  - ${quote(text("category"))}`, ...(tags.length > 0 ? ["tags:", ...tags.map((tag) => `  - ${quote(tag)}`)] : []), ""];
  return { id, files: [file("map.yaml", manifest.join("\n")), file(entrypoint, `${body}\n`)] };
}

