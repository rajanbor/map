/** Skills that stay in their author's repository: what the website and the API show. */

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { digestIntegrity } from "@missing-ai-patterns/core";
import { content, start } from "./helpers.ts";

const COMMIT = "a".repeat(40);
const TEXT = "---\nname: review\ndescription: Reviews code. Use in tests.\n---\n# Review\n\nRead the whole change. <script>alert(1)</script>\n";

function locked(name: string, license?: string) {
  const files = [{ path: "SKILL.md", sha256: createHash("sha256").update(TEXT).digest("hex"), size: TEXT.length }];
  return {
    repository: "https://github.com/acme/skills", path: `skills/${name}`, ref: `skill/acme/${name}`,
    versions: [{
      version: "2026.3.4", publishedAt: "2026-03-04T00:00:00.000Z", integrity: digestIntegrity(files), commit: COMMIT, title: name, description: `The ${name} skill.`,
      ...(license !== undefined ? { license } : {}), installable: license !== undefined, files, scripts: ["scripts/run.sh"],
      findings: [{ message: "asks for credentials", file: "SKILL.md", line: 7 }], checks: [{ id: "license", title: "License", status: "pass", method: "automated" }],
    }],
  };
}

const contentRoot = () =>
  content({
    ".map/links/acme.yaml": "repository: https://github.com/acme/skills\nskills:\n  - path: skills/open\n    category: engineering/testing\n  - path: skills/closed\n    category: engineering/testing\n  - path: skills/new\n    category: engineering/testing\n",
    ".map/links.lock.json": JSON.stringify({ lockfileVersion: 1, links: [locked("open", "MIT"), locked("closed")] }),
  });

const env = { MAP_SUBMISSIONS: "" };
const github = (raw: () => Response) => {
  const requests: string[] = [];
  const fetch = (async (url: string | URL) => {
    if (!String(url).startsWith("https://raw.githubusercontent.com/")) return Response.json(String(url).includes("/issues?") ? [] : { stargazers_count: 2 });
    requests.push(String(url));
    return raw();
  }) as typeof globalThis.fetch;
  return { fetch, requests };
};

describe("linked skills", () => {
  it("shows the author, the source, warnings, and the content at the pinned commit", async () => {
    const { fetch, requests } = github(() => new Response(TEXT));
    const server = await start({ env, contentRoot: await contentRoot(), fetch });
    const visitor = await server.session();
    const home = (await visitor.get("/")).text;
    expect(home).toContain("/r/skill/acme/open");
    expect(home).toContain("/r/skill/acme/closed");
    expect(home).not.toContain("/r/skill/acme/new");
    const page = await visitor.get("/r/skill/acme/open");
    expect(page.status).toBe(200);
    expect(page.text).toContain("Read the whole change.");
    expect(page.text).not.toContain("<script>alert(1)");
    expect(page.text).toContain(`https://github.com/acme/skills/tree/${COMMIT}/skills/open`);
    expect(page.text).toContain("map add skill/acme/open@2026.3.4");
    expect(page.text).toContain("asks for credentials");
    expect(page.text).toContain("stays in its author");
    expect((await visitor.get("/pl/r/skill/acme/open")).text).toContain("pozostaje w repozytorium autora");
    // A pinned file cannot change, so it is downloaded once.
    expect(requests).toEqual([`https://raw.githubusercontent.com/acme/skills/${COMMIT}/skills/open/SKILL.md`]);
    expect((await visitor.get("/r/skill/acme/open/files/SKILL.md")).status).toBe(404);
    expect(server.errors).toEqual([]);
  });

  it("does not download or offer a skill without an open license", async () => {
    const { fetch, requests } = github(() => new Response(TEXT));
    const visitor = await (await start({ env, contentRoot: await contentRoot(), fetch })).session();
    const { text } = await visitor.get("/r/skill/acme/closed");
    expect(text).toContain("The author states no license");
    expect(text).not.toContain("map add skill/acme/closed");
    expect(text).not.toContain("Read the whole change.");
    expect(requests).toEqual([]);
  });

  it("still works when GitHub is unavailable or sends something else", async () => {
    for (const raw of [() => new Response("", { status: 503 }), () => new Response(TEXT.replace("whole", "Whole"))]) {
      const visitor = await (await start({ env, contentRoot: await contentRoot(), fetch: github(raw).fetch })).session();
      const page = await visitor.get("/r/skill/acme/open");
      expect(page.status).toBe(200);
      expect(page.text).not.toMatch(/Read the whole change/i);
      expect(page.text).toContain("map add skill/acme/open");
    }
  });

  it("gives clients the pinned file list instead of content", async () => {
    const visitor = await (await start({ env, contentRoot: await contentRoot() })).session();
    const release = (await visitor.get("/v1/resources/skill/acme/open/versions/2026.3.4")).json();
    expect(release).toMatchObject({ origin: "linked", link: { commit: COMMIT, path: "skills/open", installable: true } });
    expect(release).not.toHaveProperty("files");
    expect(release.link).not.toHaveProperty("checks");
    const index = (await visitor.get("/registry.json")).json();
    expect(index.releases.map((entry: { ref: string }) => entry.ref)).toContain("skill/acme/closed");
  });
});
