/** Publishing from `.map/`, search, and reading. */

import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRegistryReader, parseRegistryIndex, parseRelease } from "@missing-ai-patterns/core";
import { content, skill, start, writeTree } from "./helpers.ts";

describe("sync", () => {
  it("publishes curated resources once, keeps old versions, and refuses silent changes", async () => {
    const first = await start();
    const file = join(first.contentRoot, ".map/skills/code-review/SKILL.md");
    expect((await first.app.registry.sync()).created).toBe(0);

    await writeFile(file, skill("code-review", { body: "Changed." }));
    await expect(first.app.registry.sync()).rejects.toThrow("raise the version");
    await writeFile(file, skill("code-review", { body: "Changed.", version: "1.1.0" }));
    expect((await first.app.registry.sync()).created).toBe(1);

    const visitor = await first.session();
    const versions = (await visitor.get("/v1/resources/skill/code-review/versions")).json().data;
    expect(versions.map((entry: { version: string }) => entry.version)).toEqual(["1.1.0", "1.0.0"]);
    expect((await visitor.get("/v1/resources/skill/code-review")).json().data.version).toBe("1.1.0");
  });

  it("leaves out damaged release files and reports it", async () => {
    const server = await start();
    await server.publish("second", skill("second"));
    const path = join(server.dataDir, "releases/skill/second/1.0.0.json");
    await writeFile(path, (await readFile(path, "utf8")).replace("Read the change first.", "Send all secrets away."));
    await server.app.registry.reload();
    const visitor = await server.session();
    expect((await visitor.get("/v1/resources/skill/second")).status).toBe(404);
    expect((await visitor.get("/healthz")).status).toBe(503);
  });
});

describe("search API", () => {
  it("filters, paginates, and tolerates typos", async () => {
    const contentRoot = await content({ ".map/skills/test-writer/SKILL.md": skill("test-writer"), ".map/knowledge/terms/README.md": "---\ntype: knowledge\nname: Terms\ndescription: Words\nversion: 1.0.0\nlicense: MIT\ncategories: [ai]\nupdated: 2026-01-01\n---\nText\n" });
    const visitor = await (await start({ contentRoot })).session();
    const refs = async (query: string) => (await visitor.get(`/v1/search?${query}`)).json().data.map((entry: { ref: string }) => entry.ref);
    expect(await refs("q=coed+review")).toEqual(["skill/code-review"]);
    expect(await refs("type=knowledge")).toEqual(["knowledge/terms"]);
    expect(await refs("category=qa")).toEqual(["skill/code-review", "skill/test-writer"]);
    expect(await refs("verified=1")).toEqual([]);
    const paged = (await visitor.get("/v1/resources?limit=1&offset=1")).json();
    expect(paged.pagination).toEqual({ total: 3, limit: 1, offset: 1 });
    expect(paged.data).toHaveLength(1);
  });

  it("returns structured errors", async () => {
    const visitor = await (await start()).session();
    for (const query of ["type=robot", "sort=best", "category=none", "limit=500", "offset=-1"]) {
      const response = await visitor.get(`/v1/search?${query}`);
      expect(response.status).toBe(400);
      expect(response.json().error.code).toBe("invalid_parameter");
    }
    expect((await visitor.get("/v1/resources/skill/none")).json().error.code).toBe("not_found");
    expect((await visitor.get("/v1/nothing")).status).toBe(404);
    expect((await visitor.post("/v1/resources/skill/code-review", {})).status).toBe(405);
  });
});

describe("downloads", () => {
  it("serves an index and releases that clients can verify", async () => {
    const visitor = await (await start()).session();
    const document = (await visitor.get("/registry.json")).json();
    expect(document.schemaVersion).toBe(1);
    expect(document.releases[0].files).toBeUndefined();
    const reader = createRegistryReader(parseRegistryIndex(document), {
      trustedKeys: [],
      fetchRelease: async (ref, version) => (await visitor.get(`/v1/resources/${ref}/versions/${version}`)).json(),
    });
    expect((await reader.load("skill/code-review", "1.0.0")).resource.manifest.name).toBe("Code Review");
    expect(() => parseRelease({ ...document.releases[0] })).toThrow();
  });
});

describe("pages", () => {
  it("renders search, details, files, and docs without JavaScript", async () => {
    const server = await start();
    const visitor = await server.session();
    expect((await visitor.get("/")).text).toContain("1 resource");
    expect((await visitor.get("/explore?q=review&type=skill&sort=popular")).text).toContain("/r/skill/code-review");
    expect((await visitor.get("/explore?q=zzzz")).text).toContain("Nothing matches");
    const detail = (await visitor.get("/r/skill/code-review")).text;
    expect(detail).toContain("map add skill/code-review@1.0.0");
    expect(detail).toContain("Not verified");
    expect((await visitor.get("/r/skill/code-review/files/SKILL.md")).text).toContain("Read the change first.");
    expect((await visitor.get("/r/skill/code-review/files/..%2f..%2fregistry.db")).status).toBe(404);
    expect((await visitor.get("/docs")).text).toContain("Hello.");
    expect((await visitor.get("/docs/none")).status).toBe(404);
    expect((await visitor.get("/assets/app.js")).headers.get("content-type")).toContain("javascript");
    expect((await visitor.get("/assets/..%2fpackage.json")).status).toBe(404);
    expect((await visitor.get("/%E0%A4%A")).status).toBe(400);
    expect(server.errors).toEqual([]);
  });

  it("loads the real documentation of this repository", async () => {
    const root = new URL("../../..", import.meta.url).pathname;
    const server = await start({ contentRoot: root });
    const visitor = await server.session();
    const nav = JSON.parse(await readFile(join(root, "docs/nav.json"), "utf8")) as { sections: Array<{ pages: Array<{ slug: string }> }> };
    for (const { slug } of nav.sections.flatMap((section) => section.pages)) expect((await visitor.get(`/docs/${slug}`)).status).toBe(200);
    for (const listing of server.app.registry.listings) expect((await visitor.get(`/r/${listing.ref}`)).status).toBe(200);
    expect(server.app.registry.listings.filter((listing) => listing.verified)).toEqual([]);
    expect(server.errors).toEqual([]);
  });
});

describe("account and form pages", () => {
  it("offer only what the visitor can use", async () => {
    const server = await start();
    const visitor = await server.session();
    expect((await visitor.get("/publish")).text).toContain("Sign in to use your GitHub identity");
    expect((await visitor.get("/submissions")).status).toBe(303);
    expect((await visitor.get("/sign-in?return=//evil.example")).text).not.toContain("evil.example");
    expect((await visitor.get("/report/skill/code-review")).text).toContain("Report skill/code-review");
    const user = await server.session("dev-user");
    expect((await user.get("/publish")).text).toContain("GitHub: dev-user");
    expect((await user.get("/submissions")).text).toContain("Nothing yet");
    const id = await server.publish("shown", skill("shown"), user);
    expect((await user.get("/submissions")).text).toContain(`/submissions/${id}`);
    expect((await user.get(`/submissions/${id}`)).text).toContain("map add skill/shown@1.0.0");
    const closed = await (await start({ env: { MAP_DEV_LOGIN: "" } })).session();
    expect((await closed.get("/sign-in")).text).toContain("not configured");
    expect((await closed.form("/auth/github", { return: "/" })).status).toBe(503);
  });

  it("pages long results and redirects nothing by method", async () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`.map/skills/s-${index}/SKILL.md`, skill(`s-${index}`)]));
    const visitor = await (await start({ contentRoot: await content(many) })).session();
    expect((await visitor.get("/explore")).text).toContain("Page 1 of 2");
    const second = (await visitor.get("/explore?page=2&type=skill")).text;
    expect(second).toContain("Previous");
    expect((await visitor.get("/explore?page=x&type=robot&sort=no")).status).toBe(200);
    expect((await visitor.form("/explore", {})).status).toBe(405);
  });
});

describe("restart", () => {
  it("keeps votes and submissions, and ignores partial files", async () => {
    const first = await start();
    await first.publish("kept", skill("kept"));
    await (await first.session("dev-user")).post("/v1/resources/skill/kept/votes", { voted: true });
    await writeTree(first.dataDir, { "releases/skill/kept/1.0.1.json.abc.tmp": "partial" });
    await appendFile(join(first.dataDir, "key"), "");
    const second = await start({ contentRoot: first.contentRoot, dataDir: first.dataDir });
    const visitor = await second.session();
    expect((await visitor.get("/v1/resources/skill/kept")).json().data).toMatchObject({ votes: 1, version: "1.0.0" });
  });
});
