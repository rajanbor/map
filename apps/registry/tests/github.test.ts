/** The default mode: GitHub holds the content and the votes. Also covers the Vercel build. */

import { execFile } from "node:child_process";
import { chmod, cp, lstat, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { parseTaxonomy } from "@missing-ai-patterns/core";
import { loadConfig } from "../src/config.ts";
import { area, groupCategories } from "../src/pages/layout.ts";
import { Repository } from "../src/repository.ts";
import type { Session } from "./helpers.ts";
import { skill, start } from "./helpers.ts";

const env = { MAP_SUBMISSIONS: "", MAP_DEV_LOGIN: "" };
const app = { ...env, GITHUB_CLIENT_ID: "client", GITHUB_CLIENT_SECRET: "secret" };

/** A repository on GitHub with one vote thread, and one account that can react to it. */
function github(options: { readonly threads?: boolean } = {}) {
  const state = { voted: false, down: false, expired: false, calls: [] as { method: string; url: string; authorization: string | null; body: string }[] };
  const others = 4;
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    state.calls.push({ method, url, authorization: new Headers(init.headers).get("authorization"), body: String(init.body ?? "") });
    if (state.down) return new Response("", { status: 503 });
    if (url.includes("/reactions") || url.endsWith("/graphql")) {
      if (state.expired) return new Response("", { status: 401 });
      if (url.endsWith("/graphql")) return Response.json({ data: { repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ title: "Votes: skill/code-review", reactionGroups: [{ content: "THUMBS_UP", viewerHasReacted: state.voted }] }] } } } });
      if (method === "DELETE") {
        state.voted = false;
        return new Response(null, { status: 204 });
      }
      const status = state.voted ? 200 : 201;
      state.voted = true;
      return Response.json({ id: 99 }, { status });
    }
    if (url.includes("/issues?")) return Response.json(options.threads === false ? [] : [{ number: 7, title: "Votes: skill/code-review", reactions: { "+1": others + Number(state.voted) } }, { number: 8, title: "Votes: skill/code-review", reactions: { "+1": 900 } }, { number: 9, title: "Something else" }]);
    if (url.includes("/login/oauth/access_token")) return Response.json({ access_token: "ghu_private", expires_in: 28_800 });
    if (url.endsWith("/user")) return Response.json({ id: 42, login: "octocat" });
    if (url.includes("/applications/")) return new Response(null, { status: 204 });
    return Response.json({ stargazers_count: 1234 });
  }) as typeof globalThis.fetch;
  return { state, fetch };
}

/** Signs in through the OAuth routes and returns all cookies. */
async function signIn(visitor: Session): Promise<Headers> {
  const begin = await visitor.form("/auth/github", { return: "/explore" });
  const state = new URL(begin.headers.get("location")!).searchParams.get("state")!;
  visitor.cookie = begin.headers.getSetCookie()[0]!.split(";")[0]!;
  const done = await visitor.get(`/auth/github/callback?code=abc&state=${state}`);
  expect(done.status).toBe(303);
  return done.headers;
}

describe("publishing through GitHub", () => {
  it("is the default, and has no other way to add content", async () => {
    expect(loadConfig({}).submissions).toBe(false);
    // Settings of the other mode do not apply, so nobody can moderate or use the local sign-in.
    expect(loadConfig({ MAP_DEV_LOGIN: "1", MAP_MODERATORS: "5", MAP_SIGNING_KEY_FILE: "/missing" })).toMatchObject({ devLogin: false, moderators: new Set() });
    const server = await start({ env });
    const visitor = await server.session();
    const publish = await visitor.get("/publish");
    expect([publish.status, publish.headers.get("location")]).toEqual([302, "https://github.com/rajanbor/map/blob/main/docs/registry/publishing.md"]);
    const submitted = await server.submit({ "SKILL.md": "x" }, "x");
    expect([submitted.status, submitted.json().error.code]).toEqual([403, "read_only"]);
    expect((await visitor.post("/v1/resources/skill/code-review/reports", {})).status).toBe(403);
    for (const path of ["/report/skill/code-review", "/moderation/resources/skill/code-review/verify"]) expect((await visitor.form(path, {})).status, path).toBe(403);
    for (const path of ["/sign-in", "/submissions", "/report/skill/code-review", "/moderation", "/auth/github/callback"]) expect((await visitor.get(path)).status, path).toBe(404);
    expect((await visitor.form("/auth/dev", { login: "dev-moderator" })).status).toBe(404);
    expect(server.errors).toEqual([]);
  });

  it("does not show content from an earlier local database", async () => {
    const full = await start();
    await full.publish("local-only", skill("local-only"));
    const visitor = await (await start({ env, dataDir: full.dataDir })).session();
    expect((await visitor.get("/r/skill/local-only")).status).toBe(404);
  });
});

describe("side menu", () => {
  it("shows stars and counts categories", async () => {
    const visitor = await (await start({ env, fetch: github().fetch })).session();
    const page = (await visitor.get("/explore?category=qa")).text;
    expect(page).toContain('title="GitHub: 1234 stars"');
    expect(page).toContain("1.2k");
    expect(page).toMatch(/href="\/explore\?category=engineering%2Ftesting" aria-current="page">Testing<span class="count">1</);
    // A parent counts what is in its children, and empty categories are left out.
    expect(page).toMatch(/category=engineering">Engineering<span class="count">1</);
    expect(page).not.toContain("category=ai");
  });

  it("works while GitHub is unavailable, and keeps the last known values", async () => {
    const fake = github();
    const repository = new Repository({ fetch: fake.fetch, log: () => undefined });
    expect((await repository.snapshot(0)).stars).toBe(1234);
    fake.state.down = true;
    const later = await repository.snapshot(10 * 60_000);
    expect([later.stars, later.threads.get("skill/code-review")?.votes]).toEqual([1234, 4]);
    const visitor = await (await start({ env, fetch: fake.fetch })).session();
    const page = await visitor.get("/");
    expect(page.status).toBe(200);
    expect(page.text).not.toContain("GitHub: ");
  });
});

describe("search engines and shared links", () => {
  it("lists public pages and describes each one", async () => {
    const visitor = await (await start({ env: app, fetch: github().fetch })).session();
    const sitemap = (await visitor.get("/sitemap.xml")).text;
    const addresses = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]!.replaceAll("&amp;", "&")));
    expect(addresses.map((url) => url.pathname)).toEqual(expect.arrayContaining(["/", "/explore", "/r/skill/code-review", "/docs"]));
    expect((await visitor.get("/robots.txt")).text).toContain(`Sitemap: ${addresses[0]!.origin}/sitemap.xml`);
    for (const url of addresses) {
      const page = await visitor.get(url.pathname + url.search);
      expect(page.status, url.href).toBe(200);
      expect(page.text, url.href).toContain(`<link rel="canonical" href="${url.href}">`);
      expect(page.text).toContain(`<meta property="og:image" content="${url.origin}/assets/og.png">`);
    }
    expect((await visitor.get("/assets/og.png")).headers.get("content-type")).toBe("image/png");
    for (const path of ["/explore?q=review", "/sign-in", "/r/skill/code-review/files/SKILL.md"]) expect((await visitor.get(path)).text, path).toContain('content="noindex"');
  });

  it("shows where a page belongs", async () => {
    const visitor = await (await start({ env, fetch: github().fetch })).session();
    const trail = async (path: string) => /aria-label="Breadcrumb">(.*?)<\/nav>/s.exec((await visitor.get(path)).text)![1]!.replaceAll("</li>", "|").replace(/<[^>]+>/g, "");
    expect(await trail("/r/skill/code-review")).toBe("Home|Engineering|Testing|Code Review|");
    expect(await trail("/r/skill/code-review/files/SKILL.md")).toBe("Home|Engineering|Testing|Code Review 1.0.0|SKILL.md|");
  });
});

describe("votes while developing", () => {
  const preview = { ...env, MAP_DEV_LOGIN: "1" };

  it("work without GitHub, survive a restart, and never leave the computer", async () => {
    const fake = github();
    const first = await start({ env: preview, fetch: fake.fetch });
    const visitor = await first.session();
    expect((await visitor.get("/")).text).toContain('data-vote="skill/code-review" title="Local preview: this vote stays on your computer" aria-pressed="false"');
    expect((await visitor.post("/v1/resources/skill/code-review/votes", { voted: true })).json().data).toEqual({ ref: "skill/code-review", voted: true, votes: 1 });
    const again = await (await start({ env: preview, fetch: fake.fetch, dataDir: first.dataDir })).session();
    expect((await again.get("/r/skill/code-review")).text).toContain('aria-pressed="true"');
    expect((await again.post("/v1/resources/skill/code-review/votes", { voted: false })).json().data.votes).toBe(0);
    expect(fake.state.calls.filter((call) => call.url.includes("/reactions"))).toEqual([]);
    expect((await visitor.post("/v1/resources/skill/code-review/votes", { voted: true }, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("are only for a local address without GitHub sign-in", () => {
    const on = (extra: Record<string, string>) => loadConfig({ MAP_DEV_LOGIN: "1", ...extra }).previewVotes;
    expect(on({})).toBe(true);
    expect(loadConfig({}).previewVotes).toBe(false);
    expect(on({ NODE_ENV: "production", MAP_BASE_URL: "https://map.example" })).toBe(false);
    expect(on({ HOST: "0.0.0.0" })).toBe(false);
    expect(on({ MAP_BASE_URL: "https://map.example" })).toBe(false);
    expect(on({ GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" })).toBe(false);
  });
});

describe("category colors", () => {
  const root = new URL("../../../", import.meta.url);
  const read = (path: string) => readFile(new URL(path, root), "utf8");

  it("exist and are described for every main category", async () => {
    const main = parseTaxonomy(await read(".map/taxonomy.yaml")).categories.map(({ id }) => id).filter((id) => !id.includes("/"));
    const style = await read("apps/registry/public/style.css");
    for (const id of main) {
      // Light, dark by system setting, and dark by choice.
      expect(style.split(`--c-${id}: #`).length - 1, id).toBe(3);
      expect(style).toContain(`[data-area="${id}"]`);
      for (const page of ["library/docs/schemas/taxonomy.md", "docs/pl/taxonomy.md"]) expect(await read(page), page).toContain(`| \`${id}\` |`);
    }
  });

  it("follow the main category, which comes before its subcategories", () => {
    const entry = (id: string, name: string) => ({ id, name, count: 1 });
    expect(groupCategories([entry("ai/agents", "Agents"), entry("security", "Security"), entry("ai", "Zed"), entry("ai/memory", "Memory")], "en").map(({ id }) => id)).toEqual(["security", "ai", "ai/agents", "ai/memory"]);
    expect(String(area("ai"))).toBe('class="area main" data-area="ai"');
    expect(String(area("ai/agents"))).toBe('class="area" data-area="ai"');
  });
});

describe("votes on GitHub", () => {
  it("links to the thread when sign-in is not configured", async () => {
    const visitor = await (await start({ env, fetch: github().fetch })).session();
    expect((await visitor.get("/")).text).toContain('class="vote" href="https://github.com/rajanbor/map/issues/7"');
    expect((await visitor.get("/v1/search?q=review")).json().data[0].votes).toBe(4);
    expect((await visitor.post("/v1/resources/skill/code-review/votes", { voted: true })).status).toBe(401);
  });

  it("adds and removes a reaction as the signed-in user", async () => {
    const fake = github();
    const visitor = await (await start({ env: app, fetch: fake.fetch })).session();
    expect((await visitor.post("/v1/resources/skill/code-review/votes", { voted: true })).status).toBe(401);
    await signIn(visitor);
    const vote = async (voted: boolean) => (await visitor.post("/v1/resources/skill/code-review/votes", { voted })).json().data;
    expect(await vote(true)).toEqual({ ref: "skill/code-review", voted: true, votes: 5 });
    expect((await vote(true)).votes).toBe(5);
    expect((await visitor.get("/v1/session")).json().data).toEqual({ signedIn: true, login: "octocat", votes: [{ ref: "skill/code-review", votes: 5 }] });
    expect((await vote(false)).votes).toBe(4);
    expect((await vote(false)).votes).toBe(4);
    expect((await visitor.get("/v1/session")).json().data.votes).toEqual([]);
    const reactions = fake.state.calls.filter((call) => call.url.includes("/reactions"));
    expect(new Set(reactions.map((call) => call.authorization))).toEqual(new Set(["Bearer ghu_private"]));
    expect(reactions.every((call) => call.url.startsWith("https://api.github.com/repos/rajanbor/map/issues/7/reactions"))).toBe(true);
  });

  it("waits for a thread", async () => {
    const visitor = await (await start({ env: app, fetch: github({ threads: false }).fetch })).session();
    await signIn(visitor);
    expect((await visitor.post("/v1/resources/skill/code-review/votes", { voted: true })).json().error.code).toBe("voting_unavailable");
    // The button explains why it cannot vote yet.
    expect((await visitor.get("/")).text).toContain('data-vote-note="Voting opens a few minutes after a resource is published"');
  });

  it("keeps the token secret and out of shared caches", async () => {
    const fake = github();
    const visitor = await (await start({ env: app, fetch: fake.fetch })).session();
    const cookies = (await signIn(visitor)).getSetCookie();
    const session = cookies.find((cookie) => cookie.startsWith("map_session="))!;
    expect(session).toContain("HttpOnly");
    expect(Buffer.from(session.split(/[=;]/)[1]!, "base64url").toString("latin1")).not.toContain("ghu_private");
    // PKCE ties the code to the browser that asked for it.
    expect(fake.state.calls.find((call) => call.url.includes("access_token"))!.body).toContain("code_verifier");

    const page = await visitor.get("/");
    expect(page.headers.get("cdn-cache-control")).toContain("max-age=300");
    expect(page.text).not.toContain("octocat");
    for (const path of ["/v1/session", "/v1/session/", "/sign-in"]) {
      const answer = await visitor.get(path);
      expect([answer.headers.get("cdn-cache-control"), answer.headers.get("cache-control")], path).toEqual([null, "private, no-store"]);
      expect(answer.text).not.toContain("ghu_private");
    }
    const good = visitor.cookie;
    const at = good.length - 5;
    visitor.cookie = good.slice(0, at) + (good[at] === "A" ? "B" : "A") + good.slice(at + 1);
    expect((await visitor.get("/v1/session")).json().data.signedIn).toBe(false);
    visitor.cookie = good;
    expect((await visitor.post("/v1/resources/skill/code-review/votes", { voted: true }, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("ends the session when GitHub no longer accepts it, and revokes it on sign-out", async () => {
    const fake = github();
    const visitor = await (await start({ env: app, fetch: fake.fetch })).session();
    await signIn(visitor);
    const good = visitor.cookie;
    fake.state.expired = true;
    const answer = await visitor.get("/v1/session");
    expect(answer.status).toBe(401);
    expect(visitor.cookie).toBe("map_session=");
    visitor.cookie = good;
    await visitor.form("/auth/sign-out", {});
    expect(visitor.cookie).toBe("map_session=");
    expect(fake.state.calls.at(-1)).toMatchObject({ method: "DELETE", url: "https://api.github.com/applications/client/token", body: '{"access_token":"ghu_private"}' });
  });
});

describe("Vercel build", () => {
  it("runs on its own, outside the repository", { timeout: 60_000 }, async () => {
    const output = await mkdtemp(join(tmpdir(), "map-vercel-"));
    await promisify(execFile)(process.execPath, [fileURLToPath(new URL("../scripts/build-vercel.ts", import.meta.url)), output]);
    const config = JSON.parse(await readFile(join(output, "config.json"), "utf8"));
    expect(config.routes.at(-1)).toEqual({ src: "/.*", dest: "/server" });
    expect((await readFile(join(output, "static/assets/style.css"))).length).toBeGreaterThan(0);

    // The function directory is all that Vercel deploys.
    const deployed = await mkdtemp(join(tmpdir(), "map-function-"));
    await cp(join(output, "functions/server.func"), deployed, { recursive: true });
    await rm(output, { recursive: true });
    // Vercel does not keep file modes: there, every file is executable.
    for (const path of await readdir(deployed, { recursive: true })) if ((await lstat(join(deployed, path))).isFile()) await chmod(join(deployed, path), 0o755);
    Object.assign(process.env, { VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "map.example" });
    const real = globalThis.fetch;
    // The site must also start when GitHub does not answer.
    globalThis.fetch = ((url: string | URL, init?: RequestInit) => (String(url).startsWith("http://127.0.0.1") ? real(url, init) : Promise.reject(new Error("offline")))) as typeof fetch;
    const { default: handler } = await import(/* @vite-ignore */ pathToFileURL(join(deployed, "index.mjs")).href);
    const server = createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const get = async (path: string) => {
        const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`);
        return { status: response.status, headers: response.headers, text: await response.text() };
      };
      expect((await get("/r/pattern/retrieval/chunking")).text).toContain("map add pattern/retrieval/chunking");
      expect((await get("/docs/contributing")).status).toBe(200);
      expect((await get("/pl/docs/getting-started")).text).toContain("Pierwsze kroki</h1>");
      expect(JSON.parse((await get("/registry.json")).text).patterns.length).toBeGreaterThan(0);
      const release = await get("/v1/resources/pattern/retrieval/chunking/versions/1.0.0");
      expect(release.text).toContain("README.md");
      expect(release.text).not.toContain('"executable"');
      expect((await get("/nothing")).status).toBe(404);
      const search = await get("/v1/search?q=chunking");
      expect(JSON.parse(search.text).data[0].url).toBe("https://map.example/r/pattern/retrieval/chunking");
    } finally {
      server.close();
      globalThis.fetch = real;
    }
  });
});
