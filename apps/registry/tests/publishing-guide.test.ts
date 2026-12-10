/** The templates that contributors start from must pass the checks for publishing. */

import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RESOURCE_TYPES, createRelease, discoverResources, parseLinkFile, parseTaxonomy, resolveCategory } from "@missing-ai-patterns/core";
import { writeTree } from "./helpers.ts";

const root = new URL("../../../", import.meta.url);

describe("publishing guide", () => {
  it("offers a valid template for every type", async () => {
    const guide = await readFile(new URL("docs/registry/publishing.md", root), "utf8");
    const taxonomy = parseTaxonomy(await readFile(new URL(".map/taxonomy.yaml", root), "utf8"));
    const links = [...guide.matchAll(/\((https:\/\/github\.com\/rajanbor\/map\/new\/main\?[^)]+)\)/g)].map((match) => new URL(match[1]!).searchParams);
    const seen: string[] = [];
    for (const link of links) {
      const path = link.get("filename")!.replace(/^\.map\//, "");
      if (path.startsWith("links/")) {
        for (const request of parseLinkFile(link.get("value")!, path)) expect(resolveCategory(taxonomy, request.category)).toBeDefined();
        seen.push("link");
        continue;
      }
      const dir = await writeTree(await mkdtemp(join(tmpdir(), "map-template-")), { [path]: link.get("value")! });
      const type = RESOURCE_TYPES.find((info) => info.dir === path.split("/")[0])!;
      const { resource, errors } = (await discoverResources(dir))[0]!;
      expect(errors, path).toEqual([]);
      const { manifest } = createRelease(resource!, { publishedAt: "2026-01-01T00:00:00.000Z", origin: "curated", attribution: { mode: "project" } });
      expect(manifest.updated).toBe("2026-01-01");
      expect(manifest.author?.name).toBe("Your Name");
      for (const category of manifest.categories) expect(resolveCategory(taxonomy, category)).toBeDefined();
      seen.push(type.type);
    }
    // Patterns need several files, so the guide links to their template instead.
    expect(seen.sort()).toEqual([...RESOURCE_TYPES.map((info) => info.type).filter((type) => type !== "pattern"), "link"].sort());
  });
});
