/** Security boundaries: rendering, request origin, sign-in, imports, and configuration. */

import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { importRepository, parseRepositoryUrl } from "../src/github.ts";
import { safeReturnPath } from "../src/http.ts";
import { ClientHasher, LIMITS, RateLimiter } from "../src/limits.ts";
import { renderMarkdown } from "../src/markdown.ts";
import { skill, start } from "./helpers.ts";

describe("untrusted content", () => {
  it("cannot add HTML, scripts, remote images, or unsafe links", () => {
    const { html } = renderMarkdown([
      "<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "[a](javascript:alert(1))", "[b](data:text/html,x)", "[c](//evil.example)", "[d](vbscript:x)",
      "![track](https://evil.example/p.png)", "[e](https://ok.example \"t\\\" onmouseover=x\")", "[f](java\nscript:alert(1))", "# main",
    ].join("\n\n"));
    const text = html.text;
    expect(text).not.toMatch(/<(?:script|img|iframe|svg)/i);
    expect(text).not.toMatch(/(?:href|src)="(?:javascript|data|vbscript|\/\/)/i);
    // Outside quoted attribute values there is no event handler.
    expect(text.replace(/"[^"]*"/g, '""')).not.toMatch(/<[^>]+\son\w+=/i);
    expect(text).toContain('<a href="https://evil.example/p.png" rel="noopener nofollow ugc">[track]</a>');
    expect(text).toContain('id="h-main"');
  });

  it("is escaped on every page that shows it", async () => {
    const server = await start();
    const attack = '<script>alert("x")</script>';
    const text = skill("attack", { body: `# Title\n\n${attack}` }).replace("The attack skill.", `${attack} text.`);
    const created = await server.submit({ "SKILL.md": text, "notes.html": attack }, "attack");
    expect(created.status).toBe(201);
    const { id, statusUrl } = created.json().data;
    const moderator = await server.session("dev-moderator");
    const pages = [`/moderation/submissions/${id}`, new URL(statusUrl).pathname];
    await server.publish("attack-two", skill("attack-two", { body: attack }));
    await moderator.form(`/moderation/submissions/${id}`, { decision: "publish" });
    for (const path of [...pages, "/", "/r/skill/attack", "/r/skill/attack/files/notes.html", `/explore?q=${encodeURIComponent(attack)}&tag=${encodeURIComponent(attack)}`]) {
      const response = await moderator.get(path);
      expect(response.status, path).toBe(200);
      expect(response.text, path).not.toContain("<script>alert");
      expect(response.headers.get("content-security-policy")).toContain("script-src 'self'");
      expect(response.headers.get("content-type")).toContain("text/html");
    }
  });
});

describe("requests from other sites", () => {
  it("cannot change anything", async () => {
    const server = await start();
    const user = await server.session("dev-user");
    const vote = (headers: Record<string, string>) => user.post("/v1/resources/skill/code-review/votes", { voted: true }, headers);
    expect((await vote({ origin: "https://evil.example" })).status).toBe(403);
    expect((await vote({ origin: "null" })).status).toBe(403);
    expect((await user.form("/auth/sign-out", {}, { origin: "https://evil.example" })).status).toBe(403);
    // Forms cannot send JSON, so a text/plain trick is refused as well.
    expect((await user.post("/v1/resources/skill/code-review/votes", {}, { "content-type": "text/plain" })).status).toBe(415);
    expect((await vote({})).status).toBe(200);
  });

  it("have limited size and bounded rates", async () => {
    const visitor = await (await start()).session();
    expect((await visitor.post("/v1/submissions", { content: "x".repeat(1_100_000) })).status).toBe(413);
    expect((await visitor.post("/v1/submissions", [])).status).toBe(400);
    const limiter = new RateLimiter();
    const results = Array.from({ length: LIMITS.vote.max + 1 }, () => limiter.hit("vote", "a", 1000));
    expect(results.at(-2)).toBe(0);
    expect(results.at(-1)).toBeGreaterThan(0);
    expect(limiter.hit("vote", "b", 1000)).toBe(0);
    expect(limiter.hit("vote", "a", 1000 + LIMITS.vote.windowMs)).toBe(0);
    const hasher = new ClientHasher();
    expect(hasher.hash("2001:db8:1:2::1", 0)).toBe(hasher.hash("2001:db8:1:2::2", 0));
    expect(hasher.hash("192.0.2.1", 0)).not.toBe(hasher.hash("192.0.2.1", 86_400_000));
  });
});

describe("moderation access", () => {
  it("is hidden from everyone else", async () => {
    const server = await start();
    for (const session of [await server.session(), await server.session("dev-user")]) {
      expect((await session.get("/moderation")).status).toBe(404);
      for (const path of ["/moderation/resources/skill/code-review/flag", "/moderation/resources/skill/code-review/verify", "/moderation/resources/skill/code-review/deprecate", "/moderation/reports/1"]) {
        expect((await session.form(path, { version: "1.0.0", action: "revoke", reason: "because I can" })).status).toBe(404);
      }
    }
    expect((await (await server.session()).get("/r/skill/code-review")).status).toBe(200);
  });

  it("does not show one account another account's submissions", async () => {
    const server = await start();
    const user = await server.session("dev-user");
    const created = await server.submit({ "SKILL.md": skill("private-one") }, "private-one", {}, user);
    const path = `/submissions/${created.json().data.id}`;
    expect((await user.get(path)).status).toBe(200);
    expect((await (await server.session("dev-moderator")).get(path)).status).toBe(404);
    expect((await (await server.session()).get(path)).status).toBe(303);
  });
});

describe("GitHub sign-in", () => {
  const env = { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "client-secret", MAP_DEV_LOGIN: "" };
  const github = (user: unknown): typeof fetch => async (input) => Response.json(String(input).includes("access_token") ? { access_token: "gho_test" } : user);

  it("checks state, keeps only id and login, and returns to a local path", async () => {
    const server = await start({ env, fetch: github({ id: 4242, login: "octocat", email: "private@example.com" }) });
    const visitor = await server.session();
    const begin = await visitor.form("/auth/github", { return: "/publish" });
    const target = new URL(begin.headers.get("location")!);
    expect(target.origin).toBe("https://github.com");
    expect(target.searchParams.has("scope")).toBe(false);
    const cookie = begin.headers.getSetCookie()[0]!.split(";")[0]!;
    expect((await visitor.get("/auth/github/callback?code=x&state=wrong", { cookie })).status).toBe(400);
    expect((await visitor.get(`/auth/github/callback?code=x&state=${target.searchParams.get("state")}`)).status).toBe(400);
    const done = await visitor.get(`/auth/github/callback?code=x&state=${target.searchParams.get("state")}`, { cookie });
    expect(done.status).toBe(303);
    expect(done.headers.get("location")).toBe("/publish");
    expect((await visitor.get("/v1/session")).json().data).toEqual({ signedIn: true, login: "octocat" });
    expect(Object.keys(server.app.db.get("SELECT * FROM accounts")!)).toEqual(["id", "github_id", "login", "created_at"]);
    // Only a hash of the session token is stored.
    expect(visitor.cookie).not.toContain(String(server.app.db.get("SELECT token_hash FROM sessions")!["token_hash"]));
    await visitor.form("/auth/sign-out", {});
    expect((await visitor.get("/v1/session")).json().data.signedIn).toBe(false);
  });

  it("fails closed when GitHub gives an unexpected answer", async () => {
    const server = await start({ env, fetch: github({ id: "1", login: "<b>" }) });
    const visitor = await server.session();
    const begin = await visitor.form("/auth/github", { return: "//evil.example" });
    const state = new URL(begin.headers.get("location")!).searchParams.get("state");
    expect((await visitor.get(`/auth/github/callback?code=x&state=${state}`, { cookie: begin.headers.getSetCookie()[0]!.split(";")[0]! })).status).toBe(502);
    expect((await visitor.form("/auth/dev", { login: "dev-moderator" })).status).toBe(404);
  });

  it("never returns to another site", () => {
    for (const value of ["//evil.example", "https://evil.example", "/\\evil.example", "/\nx", "", null]) expect(safeReturnPath(value)).toBe("/");
    expect(safeReturnPath("/r/skill/a?version=1.0.0")).toBe("/r/skill/a?version=1.0.0");
  });
});

describe("repository import", () => {
  const COMMIT = "a".repeat(40);
  const fake = (tree: unknown[], calls: string[] = []): typeof fetch => async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/commits/")) return Response.json({ sha: COMMIT });
    if (url.includes("/git/trees/")) return Response.json({ tree });
    return new Response(skill("imported"));
  };
  const blob = (path: string, extra: Record<string, unknown> = {}) => ({ path, mode: "100644", type: "blob", size: 200, ...extra });

  it("accepts only GitHub repository URLs", () => {
    for (const url of ["http://github.com/a/b", "https://github.com.evil.example/a/b", "https://evil.example/https://github.com/a/b", "https://user@github.com/a/b", "https://github.com/a", "https://github.com/a/b/tree/main/../../x", "https://github.com/a/b/tree/main/%2e%2e/x", "file:///etc/passwd", "http://169.254.169.254/", "https://github.com/a/..", "https://github.com/a/b?x=1"]) {
      expect(() => parseRepositoryUrl(url), url).toThrow();
    }
    expect(parseRepositoryUrl("https://github.com/a/b.git")).toEqual({ owner: "a", repo: "b", path: "" });
    expect(parseRepositoryUrl("https://github.com/a/b/blob/main/skills/x/SKILL.md")).toEqual({ owner: "a", repo: "b", ref: "main", path: "skills/x" });
  });

  it("reads one directory at a fixed commit, from known hosts only", async () => {
    const calls: string[] = [];
    const server = await start({ fetch: fake([blob("skills/imported/SKILL.md"), blob("other/big.bin", { size: 10_000_000 })], calls) });
    const created = await (await server.session()).post("/v1/submissions", { type: "skill", repository: "https://github.com/a/b/tree/main/skills/imported", rightsConfirmed: true });
    expect(created.json()).toMatchObject({ data: { ref: "skill/imported" } });
    expect(new Set(calls.map((url) => new URL(url).host))).toEqual(new Set(["api.github.com", "raw.githubusercontent.com"]));
    expect(calls.at(-1)).toContain(COMMIT);
  });

  it("refuses links, submodules, and oversized directories before downloading", async () => {
    const location = parseRepositoryUrl("https://github.com/a/b");
    for (const entry of [blob("link", { mode: "120000" }), blob("module", { mode: "160000", type: "commit" }), blob("big", { size: 600_000 })]) {
      const calls: string[] = [];
      await expect(importRepository(location, { fetch: fake([entry], calls) })).rejects.toThrow();
      expect(calls.some((url) => url.includes("raw.githubusercontent.com"))).toBe(false);
    }
    await expect(importRepository(location, { fetch: fake(Array.from({ length: 101 }, (_, index) => blob(`f${index}`))) })).rejects.toThrow("101 files");
    await expect(importRepository(location, { fetch: async () => new Response("", { status: 404 }) })).rejects.toThrow("not found");
  });
});

describe("configuration", () => {
  it("refuses unsafe combinations", () => {
    const base = { MAP_BASE_URL: "https://map.example", NODE_ENV: "production", MAP_SUBMISSIONS: "1" };
    expect(loadConfig(base).production).toBe(true);
    expect(() => loadConfig({ ...base, MAP_DEV_LOGIN: "1" })).toThrow("cannot be used in production");
    expect(() => loadConfig({ MAP_SUBMISSIONS: "1", MAP_DEV_LOGIN: "1", HOST: "0.0.0.0" })).toThrow("loopback");
    expect(() => loadConfig({ MAP_SUBMISSIONS: "1", MAP_DEV_LOGIN: "1", MAP_BASE_URL: "https://map.example" })).toThrow("loopback");
    expect(() => loadConfig({ ...base, MAP_BASE_URL: "http://map.example" })).toThrow("https");
    expect(() => loadConfig({ GITHUB_CLIENT_ID: "x" })).toThrow("both");
    expect(() => loadConfig({ MAP_SUBMISSIONS: "1", MAP_MODERATORS: "octocat" })).toThrow("numeric");
    expect(() => loadConfig({ MAP_SUBMISSIONS: "1", MAP_TRUSTED_KEYS: "abc" })).toThrow("MAP_TRUSTED_KEYS");
    expect(() => loadConfig({ PORT: "x" })).toThrow("PORT");
  });
});
