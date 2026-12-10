/**
 * Documentation pages, read from `docs/` in the repository. `docs/nav.json` lists them,
 * and `docs/<locale>/index.json` lists their translations.
 */

import { readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import type { Value } from "./html.ts";
import { Html, html, icon, isIcon } from "./html.ts";
import type { Locale, Translate } from "./i18n.ts";
import { renderMarkdown } from "./markdown.ts";
import { REPOSITORY_URL, area, breadcrumbs } from "./pages/layout.ts";
import type { TranslationIndex } from "./translations.ts";
import { digestOf } from "./translations.ts";

interface Page {
  readonly slug: string;
  readonly title: string;
  readonly file: string;
  readonly icon?: string;
}

interface Nav {
  readonly sections: ReadonlyArray<{ readonly title: string; readonly pages: readonly Page[] }>;
}

export const docsUrl = (slug: string): string => `/docs${slug === "" ? "" : `/${slug}`}`;

/** Shows the main categories in a table with the colors of the website. */
const colored = (content: Html): Html => new Html(content.text.replace(/<td><code>([a-z-]+)<\/code>/g, (_, id: string) => html`<td><code ${area(id)}>${id}</code>`.text));

export class Docs {
  private readonly nav: Nav;
  private readonly sources: ReadonlyMap<string, string>;
  private readonly translations: ReadonlyMap<Locale, TranslationIndex>;

  private constructor(nav: Nav, sources: ReadonlyMap<string, string>, translations: ReadonlyMap<Locale, TranslationIndex>) {
    this.nav = nav;
    this.sources = sources;
    this.translations = translations;
  }

  static async load(contentRoot: string, translations: ReadonlyMap<Locale, TranslationIndex>): Promise<Docs> {
    const nav = JSON.parse(await readFile(join(contentRoot, "docs/nav.json"), "utf8")) as Nav;
    const files = [...nav.sections.flatMap((section) => section.pages), ...[...translations.values()].flatMap((index) => Object.values(index.pages))].flatMap((page) => page.file ?? []);
    const sources = await Promise.all(files.map(async (file) => [file, await readFile(join(contentRoot, file), "utf8")] as const));
    return new Docs(nav, new Map(sources), translations);
  }

  private get pages(): readonly Page[] {
    return this.nav.sections.flatMap((section) => section.pages);
  }

  get slugs(): readonly string[] {
    return this.pages.map((page) => page.slug);
  }

  page(slug: string, t: Translate): { readonly title: string; readonly body: Value; readonly side: Value } | undefined {
    const { pages } = this;
    const index = pages.findIndex((page) => page.slug === slug);
    const current = pages[index];
    if (current === undefined) return undefined;
    const translation = this.translations.get(t.locale);
    const translated = translation?.pages[slug];
    const file = translated?.file ?? current.file;
    const original = this.sources.get(current.file)!;
    const title = (page: Page) => translation?.pages[page.slug]?.title ?? page.title;
    const heading = (section: { readonly title: string }) => translation?.sections[section.title] ?? section.title;

    const content = renderMarkdown(this.sources.get(file)!, {
      trusted: true,
      resolve: (target) => {
        if (target.startsWith("/")) return target;
        const [path = "", fragment] = target.split("#");
        const linked = posix.normalize(posix.join(posix.dirname(file), path));
        if (linked.startsWith("..")) return undefined;
        const page = pages.find((candidate) => candidate.file === linked || translation?.pages[candidate.slug]?.file === linked);
        if (page !== undefined) return `${docsUrl(page.slug)}${fragment === undefined ? "" : `#h-${fragment}`}`;
        return `${REPOSITORY_URL}/blob/main/${linked}`;
      },
    });
    const missing = t.locale !== "en" && translated?.file === undefined;
    const outdated = translated?.file !== undefined && translated.source !== digestOf(original);
    const notice = (missing || outdated) && html`<p class="note">${t(missing ? "This page is available only in English." : "The English version is newer than this translation.")}${outdated && html` <a href="${REPOSITORY_URL}/blob/main/${current.file}">${t("Read it in English")}</a>`}</p>`;

    const section = this.nav.sections.find((candidate) => candidate.pages.includes(current))!;
    const previous = pages[index - 1];
    const next = pages[index + 1];
    const side = html`<nav class="categories" aria-label="${t("Documentation")}"><div class="tree" data-tree>${this.nav.sections.map((entry) => html`<section class="branch${entry === section && " open"}"><h2><button type="button" aria-expanded="${entry === section ? "true" : "false"}">${heading(entry)}</button></h2><div class="fold"><ul>${entry.pages.map((page) => html`<li><a href="${docsUrl(page.slug)}"${page === current && html` aria-current="page"`}>${isIcon(page.icon) && icon(page.icon)}<span>${title(page)}</span></a></li>`)}</ul></div></section>`)}</div></nav>`;
    const body = html`<div data-swap="docs">${breadcrumbs([{ label: t("Docs"), url: "/docs" }, { label: heading(section) }], title(current), t)}<article class="prose"${missing && html` lang="en"`}>${notice}${slug === "taxonomy" ? colored(content.html) : content.html}
<nav class="pages" aria-label="${t("Pages")}">${previous !== undefined && html`<a rel="prev" href="${docsUrl(previous.slug)}">${title(previous)}</a>`}<span></span>${next !== undefined && html`<a rel="next" href="${docsUrl(next.slug)}">${title(next)}</a>`}</nav></article></div>`;
    return { title: title(current), body, side };
  }
}
