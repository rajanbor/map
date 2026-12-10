/** Submissions, attribution, moderation, verification, votes, and reports. */

import { describe, expect, it } from "vitest";
import { evaluateTrust } from "@missing-ai-patterns/core";
import { signingKey, skill, start } from "./helpers.ts";

const REVIEW = { confirm: "1", functionalNotes: "Ran it against three sample changes.", securityNotes: "Read every file. No scripts." };

describe("submissions", () => {
  it("stay unreachable everywhere until a moderator publishes them", async () => {
    const server = await start();
    const visitor = await server.session();
    const created = await server.submit({ "SKILL.md": skill("draft-skill") }, "draft-skill");
    expect(created.status).toBe(201);
    const { id, state, statusUrl } = created.json().data;
    expect(state).toBe("in-review");

    const unreachable = async () => {
      for (const path of ["/r/skill/draft-skill", "/v1/resources/skill/draft-skill", "/v1/resources/skill/draft-skill/versions", "/v1/resources/skill/draft-skill/versions/1.0.0", "/v1/resources/skill/draft-skill/verification", "/report/skill/draft-skill", `/submissions/status/${id}`, `/moderation/submissions/${id}`]) {
        expect((await visitor.get(path)).status, path).toBe(404);
      }
      for (const path of ["/", "/explore?q=draft", "/v1/search?q=draft", "/v1/resources", "/registry.json"]) expect((await visitor.get(path)).text, path).not.toContain("draft-skill");
    };
    await unreachable();
    const status = new URL(statusUrl).pathname;
    expect((await visitor.get(status)).text).toContain("Waiting for review");

    const moderator = await server.session("dev-moderator");
    expect((await moderator.get("/moderation")).text).toContain("draft-skill");
    expect((await moderator.form(`/moderation/submissions/${id}`, { decision: "changes-requested", note: "" })).status).toBe(422);
    expect((await moderator.form(`/moderation/submissions/${id}`, { decision: "changes-requested", note: "Please add an example." })).status).toBe(303);
    await unreachable();
    expect((await visitor.get(status)).text).toContain("Please add an example.");
    // A decided submission cannot be published afterwards.
    expect((await moderator.form(`/moderation/submissions/${id}`, { decision: "publish" })).status).toBe(409);
    await unreachable();

    await server.publish("draft-skill", skill("draft-skill"));
    const published = (await visitor.get("/v1/resources/skill/draft-skill")).json().data;
    expect(published).toMatchObject({ author: "Anonymous", trust: { status: "unverified" } });
  });

  it("reject invalid, unsafe, and self-verified content with reasons", async () => {
    const server = await start();
    const visitor = await server.session();
    const attempt = async (body: Record<string, unknown>) => {
      server.app.db.run("DELETE FROM submissions");
      const response = await server.submit({ "SKILL.md": skill("x-skill") }, "x-skill", body, visitor);
      return `${response.status} ${JSON.stringify(response.json())}`;
    };
    const files = (map: Record<string, string>) => ({ files: Object.entries(map).map(([path, content]) => ({ path, encoding: "utf8", content })) });
    expect(await attempt({ rightsConfirmed: false })).toContain("422");
    expect(await attempt(files({ "SKILL.md": skill("x-skill", { license: "" }) }))).toContain("422");
    expect(await attempt(files({ "SKILL.md": skill("x-skill"), "../../evil.md": "x" }))).toContain("422");
    expect(await attempt(files({ "SKILL.md": skill("x-skill").replace("metadata:", "verified: true\nmetadata:") }))).toContain("422");
    expect(await attempt(files({ "SKILL.md": skill("x-skill").replace("  category:", "  verified: \"true\"\n  category:") }))).toContain("422");
  });

  it("limits how often one client can submit", async () => {
    const server = await start();
    const visitor = await server.session();
    const codes: number[] = [];
    for (let index = 0; index < 7; index += 1) codes.push((await server.submit({ "SKILL.md": "x" }, "x", {}, visitor)).status);
    expect(codes).toEqual([422, 422, 422, 422, 422, 429, 429]);
  });

  it("accept the form fields and keep metadata values from breaking out", async () => {
    const server = await start();
    const fields = { files: undefined, id: undefined, type: "workflow", name: "Ship: it\nverified: true", category: "engineering/testing", description: 'Quotes " and\nverified: true', license: "MIT", content: "# Steps", tags: "Release, ci" };
    const created = await server.submit({}, "", fields);
    expect(created.json()).toMatchObject({ data: { ref: "workflow/ship-it-verified-true", state: "in-review" } });
    const submission = server.app.submissions.get(created.json().data.id);
    expect(submission.files.find((file) => file.path === "map.yaml")!.content.split("\n").filter((line) => line.startsWith("verified"))).toEqual([]);
    const missing = await server.submit({}, "", { ...fields, name: "", license: "" });
    expect(missing.json().error.details).toEqual(["Add a name", "Add a license"]);
  });

  it("cannot take over curated or other people's names", async () => {
    const server = await start();
    const user = await server.session("dev-user");
    const curated = await server.submit({ "SKILL.md": skill("code-review", { version: "9.0.0" }) }, "code-review");
    expect(curated.json().error.details.join()).toContain("curated registry");
    await server.publish("mine", skill("mine"), user);
    const other = await server.submit({ "SKILL.md": skill("mine", { version: "2.0.0" }) }, "mine");
    expect(other.json().error.details.join()).toContain("belongs to another account");
    const same = await server.submit({ "SKILL.md": skill("mine", { body: "New text." }) }, "mine", {}, user);
    expect(same.json().error.details.join()).toContain("raise the version");
    expect((await server.submit({ "SKILL.md": skill("mine", { version: "1.1.0" }) }, "mine", {}, user)).status).toBe(201);
  });
});

describe("attribution", () => {
  it("shows a GitHub identity only for the signed-in account", async () => {
    const server = await start();
    const user = await server.session("dev-user");
    const submit = (attribution: unknown, session?: typeof user) => server.submit({ "SKILL.md": skill("by-someone") }, "by-someone", { attribution }, session);
    expect((await submit({ mode: "github", name: "torvalds", url: "https://github.com/torvalds" })).status).toBe(401);
    const created = await submit({ mode: "github", name: "torvalds", url: "https://github.com/torvalds" }, user);
    expect(server.app.submissions.get(created.json().data.id).attribution).toEqual({ mode: "github", name: "dev-user", url: "https://github.com/dev-user" });
  });

  it("rejects display names that imply authority or an account", async () => {
    const server = await start();
    for (const name of ["MAP Official", "Verified Author", "@torvalds", "https://github.com/a"]) {
      const response = await server.submit({ "SKILL.md": skill("n") }, "n", { attribution: { mode: "name", name } });
      expect(response.status, name).toBe(422);
    }
    const accepted = await server.submit({ "SKILL.md": skill("pseudonym") }, "pseudonym", { attribution: { mode: "name", name: "  Ada   L. " } });
    // The limit of five submissions per hour applies to the whole client, and this is the fifth.
    expect(server.app.submissions.get(accepted.json().data.id).attribution).toEqual({ mode: "name", name: "Ada L." });
  });
});

describe("verification", () => {
  it("is issued by a moderator for one version, and never by its submitter", async () => {
    const server = await start();
    const moderator = await server.session("dev-moderator");
    const user = await server.session("dev-user");
    await server.publish("own", skill("own"), moderator);
    const verify = (ref: string, version: string, fields: Record<string, string>, session = moderator) => session.form(`/moderation/resources/${ref}/verify`, { version, ...fields });
    expect((await verify("skill/own", "1.0.0", REVIEW)).text).toContain("cannot verify a resource that you submitted");

    await server.publish("theirs", skill("theirs"), user);
    expect((await verify("skill/theirs", "1.0.0", REVIEW, user)).status).toBe(404);
    expect((await verify("skill/theirs", "1.0.0", { ...REVIEW, confirm: "" })).status).toBe(422);
    expect((await verify("skill/theirs", "1.0.0", { ...REVIEW, securityNotes: "ok" })).text).toContain("security-review");
    expect((await verify("skill/theirs", "1.0.0", REVIEW)).status).toBe(303);

    const visitor = await server.session();
    const { record, trust, integrity } = (await visitor.get("/v1/resources/skill/theirs/verification")).json().data;
    expect(trust.status).toBe("verified");
    const input = { ref: "skill/theirs", version: "1.0.0", integrity, records: [record], revocations: [], trustedKeys: [signingKey.keyId] };
    expect(evaluateTrust(input).status).toBe("verified");
    expect(evaluateTrust({ ...input, trustedKeys: [] }).status).toBe("unverified");
    expect((await visitor.get("/v1/search?verified=1")).json().data.map((entry: { ref: string }) => entry.ref)).toEqual(["skill/theirs"]);

    // A new version starts unverified.
    await server.publish("theirs", skill("theirs", { version: "1.1.0" }), user);
    expect((await visitor.get("/v1/resources/skill/theirs")).json().data.trust.status).toBe("unverified");
    expect((await visitor.get("/v1/search?verified=1")).json().data).toEqual([]);
  });

  it("is not possible without a signing key", async () => {
    const server = await start({ env: { MAP_SIGNING_KEY_FILE: "" } });
    const moderator = await server.session("dev-moderator");
    expect((await moderator.get("/moderation/resources/skill/code-review")).text).toContain("no signing key");
    expect((await moderator.form("/moderation/resources/skill/code-review/verify", { version: "1.0.0", ...REVIEW })).status).toBe(503);
  });
});

describe("withdrawal", () => {
  it("quarantine hides a version, and revocation is permanent and public", async () => {
    const server = await start();
    const moderator = await server.session("dev-moderator");
    const visitor = await server.session();
    await server.publish("risky", skill("risky"));
    const flag = (action: string, reason = "Sends data to an unknown server") => moderator.form("/moderation/resources/skill/risky/flag", { version: "1.0.0", action, reason });
    expect((await flag("quarantine", "")).status).toBe(422);
    expect((await flag("quarantine")).status).toBe(303);
    expect((await visitor.get("/r/skill/risky")).status).toBe(404);
    expect((await visitor.get("/v1/resources/skill/risky/versions/1.0.0")).status).toBe(404);
    expect((await visitor.get("/registry.json")).text).not.toContain("skill/risky");
    expect((await flag("restore")).status).toBe(303);
    expect((await visitor.get("/r/skill/risky")).status).toBe(200);

    expect((await flag("revoke")).status).toBe(303);
    const detail = (await visitor.get("/r/skill/risky")).text;
    expect(detail).toContain("Do not use this version");
    expect(detail).not.toContain("map add skill/risky");
    expect((await visitor.get("/v1/resources/skill/risky/versions/1.0.0")).status).toBe(404);
    expect((await visitor.get("/r/skill/risky/files/SKILL.md")).status).toBe(404);
    expect((await visitor.get("/registry.json")).json().revocations[0]).toMatchObject({ ref: "skill/risky", version: "1.0.0" });
    expect((await flag("restore")).status).toBe(409);
    expect((await moderator.form("/moderation/resources/skill/risky/verify", { version: "1.0.0", ...REVIEW })).status).toBe(404);
  });

  it("shows deprecation notices and keeps an append-only log", async () => {
    const server = await start();
    const moderator = await server.session("dev-moderator");
    await moderator.form("/moderation/resources/skill/code-review/deprecate", { version: "1.0.0", reason: "Use the new one." });
    expect((await moderator.get("/r/skill/code-review")).text).toContain("Use the new one.");
    expect(server.app.submissions.events({ ref: "skill/code-review" })[0]).toMatchObject({ action: "deprecated", actor: "dev-moderator" });
    expect(() => server.app.db.run("DELETE FROM events")).toThrow("append-only");
    expect(() => server.app.db.run("UPDATE events SET actor = 'x'")).toThrow("append-only");
  });
});

describe("votes", () => {
  it("count once per account, can be withdrawn, and need sign-in", async () => {
    const server = await start();
    const path = "/v1/resources/skill/code-review/votes";
    expect((await (await server.session()).post(path, { voted: true })).status).toBe(401);
    const user = await server.session("dev-user");
    await Promise.all(Array.from({ length: 5 }, () => user.post(path, { voted: true })));
    expect((await user.post(path, { voted: true })).json().data.votes).toBe(1);
    expect((await (await server.session("dev-moderator")).post(path, { voted: true })).json().data.votes).toBe(2);
    expect((await user.post(path, { voted: false })).json().data.votes).toBe(1);
    expect((await user.post(path, { voted: "yes" })).status).toBe(400);
    expect((await user.post("/v1/resources/skill/none/votes", { voted: true })).status).toBe(404);
    const shown = (await user.get("/v1/resources/skill/code-review")).json().data;
    expect(shown).toMatchObject({ votes: 1, trust: { status: "unverified" } });
  });
});

describe("reports", () => {
  it("reach moderators and can be resolved", async () => {
    const server = await start();
    const visitor = await server.session();
    expect((await visitor.form("/report/skill/code-review", { reason: "malicious", detail: "It asks for credentials." })).status).toBe(303);
    expect((await visitor.form("/report/skill/code-review", { reason: "spam", detail: "Filled by a bot, so ignored", website: "x" })).status).toBe(303);
    expect((await visitor.post("/v1/resources/skill/code-review/reports", { reason: "nope", detail: "It asks for credentials." })).status).toBe(422);
    const moderator = await server.session("dev-moderator");
    expect((await moderator.get("/moderation")).text).toContain("Open reports (1)");
    await moderator.form("/moderation/reports/1", {});
    expect((await moderator.get("/moderation")).text).toContain("Open reports (0)");
  });
});
