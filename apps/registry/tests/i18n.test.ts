/** The second language: complete texts, separate addresses, and a fallback to English. */

import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RESOURCE_TYPES, discoverResources, parseTaxonomy } from "@missing-ai-patterns/core";
import { TRANSLATE, localizeLinks } from "../src/i18n.ts";
import { pl } from "../src/locales/pl.ts";
import type { TranslationIndex } from "../src/translations.ts";
import { digestOf } from "../src/translations.ts";
import { content, skill, start } from "./helpers.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFile(join(root, path), "utf8");
const env = { MAP_SUBMISSIONS: "" };

describe("interface texts", () => {
  it("has a Polish text for everything the interface can show", async () => {
    const folder = join(root, "apps/registry/src");
    const files = (await readdir(folder, { recursive: true })).filter((name) => name.endsWith(".ts") && !name.startsWith("locales"));
    const source = (await Promise.all(files.map((name) => readFile(join(folder, name), "utf8")))).join("\n");
    const used = new Set([...source.matchAll(/\bt\("((?:[^"\\]|\\.)+)"/g)].map((match) => match[1]!));
    expect(used.size).toBeGreaterThan(40);
    // Chosen at run time: either side of a condition, labels, and names of checks.
    for (const match of source.matchAll(/\bt\([^()"]*(?:"[^"]*" )?\? "([^"]+)" : "([^"]+)"\)/g)) used.add(match[1]!).add(match[2]!);
    for (const match of source.matchAll(/\b(?:label|hint): "([^"]+)"/g)) used.add(match[1]!);
    for (const match of (await read("packages/core/src/checks.ts")).matchAll(/\btitle: "([^"]+)"/g)) used.add(match[1]!);
    for (const info of RESOURCE_TYPES) used.add(info.label).add(info.plural);
    expect([...used].filter((text) => pl.text[text] === undefined)).toEqual([]);
    // Values such as {name} have to survive the translation.
    const values = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
    for (const [text, translated] of Object.entries(pl.text)) expect(values(translated), text).toEqual(values(text));
  });

  it("gives the browser script every text it uses", async () => {
    const script = await read("apps/registry/public/app.js");
    const visitor = await (await start({ env })).session();
    const page = (await visitor.get("/pl")).text;
    const texts = [...script.matchAll(/\bt\("([^"]+)"\)/g)].map((match) => match[1]!);
    expect(texts.length).toBeGreaterThan(5);
    for (const text of texts) expect(page, text).toContain(pl.text[text]!);
  });

  it("uses Polish plural forms", () => {
    expect([1, 2, 5, 22, 25].map((amount) => TRANSLATE.pl.count(amount, "resource"))).toEqual(["1 zasób", "2 zasoby", "5 zasobów", "22 zasoby", "25 zasobów"]);
    expect([1, 2].map((amount) => TRANSLATE.en.count(amount, "resource"))).toEqual(["1 resource", "2 resources"]);
  });

  it("keeps shared addresses out of the language prefix", () => {
    const page = '<a href="/docs">a</a><a href="/">b</a><form action="/explore"></form><link href="/assets/style.css"><a href="/v1/search"></a><a href="https://example.com/docs"></a><a href="//example.com"></a>';
    expect(localizeLinks(page, "pl")).toBe('<a href="/pl/docs">a</a><a href="/pl">b</a><form action="/pl/explore"></form><link href="/assets/style.css"><a href="/v1/search"></a><a href="https://example.com/docs"></a><a href="//example.com"></a>');
    expect(localizeLinks(page, "en")).toBe(page);
  });
});

describe("Polish website", () => {
  const index = (source: string): TranslationIndex => ({
    sections: { Docs: "Dokumenty" },
    pages: { "": { title: "Wprowadzenie", file: "docs/pl/README.md", source } },
    categories: { "engineering/testing": "Testowanie" },
    resources: { "skill/code-review@1.0.0": "Przegląda zmianę.", "skill/changed@1.0.0": "Stary opis." },
  });
  const server = async (source = digestOf("# Introduction\n\nHello.\n")) =>
    (await start({
      env,
      contentRoot: await content({
        "docs/pl/index.json": JSON.stringify(index(source)),
        "docs/pl/README.md": "# Wprowadzenie\n\nCześć.\n",
        ".map/skills/changed/SKILL.md": skill("changed", { version: "1.1.0" }),
      }),
    })).session();

  it("translates pages, content, and search, and links the languages", async () => {
    const visitor = await server();
    const page = (await visitor.get("/pl")).text;
    expect(page).toContain('<html lang="pl"');
    expect(page).toContain("Wszystkie typy");
    expect(page).toContain("Przegląda zmianę.");
    expect(page).toContain("Testowanie");
    expect(page).toContain('href="/pl/r/skill/code-review"');
    expect(page).not.toMatch(/href="\/(explore|docs|r\/)/);
    const english = (await visitor.get("/")).text;
    expect(english).toContain("The code-review skill.");
    for (const text of [page, english]) expect(text).toMatch(/<link rel="alternate" hreflang="pl" href="[^"]+\/pl">/);
    // A translation belongs to one version, so a newer version never shows an old text.
    expect(page).not.toContain("Stary opis.");
    expect((await visitor.get(`/pl/explore?q=${encodeURIComponent("przegląda")}`)).text).toContain("/pl/r/skill/code-review");
    const found = async (lang: string) => (await visitor.get(`/v1/search?lang=${lang}&q=${encodeURIComponent("przegląda")}`)).json().data.length as number;
    expect([await found("pl"), await found("en")]).toEqual([1, 0]);
  });

  it("has a language only for pages that can be read", async () => {
    const visitor = await server();
    for (const path of ["/pl/v1/search", "/pl/assets/style.css", "/pl/registry.json", "/pl/robots.txt", "/de", "/pl/pl"]) expect((await visitor.get(path)).status, path).toBe(404);
    expect((await visitor.form("/pl/auth/sign-out", {})).status).toBe(404);
    expect((await visitor.get("/pl/nope")).text).toContain(pl.text["Not found"]!);
  });

  it("says when a documentation page is English or older than the English text", async () => {
    const current = (await (await server()).get("/pl/docs")).text;
    expect(current).toContain("Cześć.");
    expect(current).not.toContain('class="note');
    expect((await (await server("000000000000")).get("/pl/docs")).text).toMatch(/class="note[\s\S]*Cześć\./);
    const untranslated = (await (await (await start({ env })).session()).get("/pl/docs")).text;
    expect(untranslated).toMatch(/class="note[\s\S]*Hello\./);
  });
});

describe("docs/pl/index.json", () => {
  it("refers to pages, categories, and resources that exist", async () => {
    const index = JSON.parse(await read("docs/pl/index.json")) as TranslationIndex;
    const nav = JSON.parse(await read("docs/nav.json")) as { sections: { title: string; pages: { slug: string }[] }[] };
    expect(Object.keys(index.sections).sort()).toEqual(nav.sections.map((section) => section.title).sort());
    expect(Object.keys(index.pages).sort()).toEqual(nav.sections.flatMap((section) => section.pages.map((page) => page.slug)).sort());
    const taxonomy = parseTaxonomy(await read(".map/taxonomy.yaml"));
    expect(Object.keys(index.categories).sort()).toEqual(taxonomy.categories.map((category) => category.id).sort());
    const found = await discoverResources(join(root, ".map"));
    const known = found.flatMap(({ resource }) => (resource === undefined ? [] : [resource.ref]));
    expect(known.length).toBeGreaterThan(0);
    for (const key of Object.keys(index.resources)) expect(known).toContain(key.split("@")[0]);
  });
});
