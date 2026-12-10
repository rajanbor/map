/** Page shell: top bar, side menu with categories, search, and the panel with the content. */

import type { Account } from "../auth.ts";
import type { Html, IconName, Value } from "../html.ts";
import { html, icon } from "../html.ts";
import type { Locale, Translate } from "../i18n.ts";
import { LOCALES, localPath, localizeLinks } from "../i18n.ts";
import { REPOSITORY_URL } from "../repository.ts";

export interface CategoryCount {
  readonly id: string;
  readonly name: string;
  readonly count: number;
}

/** Attributes that give a category the color of its main category. Subcategories are stronger. */
export const area = (id: string): Html => html`class="area${!id.includes("/") && " main"}" data-area="${id.split("/")[0]}"`;

/** Main categories by name, each followed by its subcategories. */
export function groupCategories(categories: readonly CategoryCount[], locale: Locale): CategoryCount[] {
  const names = new Map(categories.map(({ id, name }) => [id, name]));
  const main = (id: string) => names.get(id.split("/")[0]!) ?? id;
  return [...categories].sort((a, b) => main(a.id).localeCompare(main(b.id), locale) || Number(a.id.includes("/")) - Number(b.id.includes("/")) || a.name.localeCompare(b.name, locale));
}

export interface View {
  readonly t: Translate;
  readonly account: Account | undefined;
  readonly signInAvailable: boolean;
  /** False when publishing and voting happen on GitHub. */
  readonly submissions: boolean;
  /** Without the language prefix. */
  readonly path: string;
  readonly baseUrl: URL;
  readonly stars?: number;
  readonly categories: readonly CategoryCount[];
}

export { REPOSITORY_URL };
export const publishGuideUrl = (locale: Locale): string => `${REPOSITORY_URL}/blob/main/docs/${locale === "en" ? "" : `${locale}/`}registry/publishing.md`;

/** Texts of `public/app.js`. Only pages in another language carry them. */
const SCRIPT_TEXTS = ["Copied", "Could not copy", "Could not save the vote. Try again.", "Searching…", "No exact match. Related:", "Show all results", "Nothing matches. Try a broader word.", "Suggestions are unavailable. Press Enter to search."];

export const compact = (count: number): string => (count < 1000 ? String(count) : `${(count / 1000).toFixed(count < 10_000 ? 1 : 0).replace(/\.0$/, "")}k`);

interface PageOptions {
  readonly description?: string;
  /** Replaces the categories in the side menu. */
  readonly side?: Value;
  /** The selected category. */
  readonly category?: string;
  /** This page without the language prefix, for the language links. The path by default. */
  readonly here?: string;
  /** Text in the search field. */
  readonly query?: string;
  /** The public address of this content. Pages without one are not for search engines. */
  readonly canonical?: string;
}

function account(view: View): Value {
  const { t } = view;
  const back = encodeURIComponent(localPath(view.path, t.locale));
  if (view.submissions) {
    return html`${view.account?.moderator === true && html`<a href="/moderation">${t("Moderation")}</a>`}
    ${view.account !== undefined && html`<a href="/submissions">${view.account.login}</a><form method="post" action="/auth/sign-out"><button class="link">${t("Sign out")}</button></form>`}
    ${view.account === undefined && view.signInAvailable && html`<a href="/sign-in?return=${back}">${t("Sign in")}</a>`}`;
  }
  // These pages are cached for everyone, so a script fills in who is signed in.
  return view.signInAvailable && html`<a href="/sign-in?return=${back}" data-signed-out data-sync>${icon("github")}${t("Sign in to vote")}</a><form method="post" action="/auth/sign-out" data-signed-in hidden><span data-login></span><button class="link">${t("Sign out")}</button></form>`;
}

export function page(view: View, title: string, body: Value, options: PageOptions = {}): string {
  const { t } = view;
  const item = (path: string, name: IconName, label: string) => {
    const current = path === "/" ? (view.path === "/" || view.path === "/explore") && options.category === undefined : view.path === path || view.path.startsWith(`${path}/`);
    return html`<li><a href="${path}"${current && html` aria-current="page"`}>${icon(name)}${t(label)}</a></li>`;
  };
  const publish: Html = html`<a class="pill info" href="${view.submissions ? "/publish" : publishGuideUrl(t.locale)}">${icon("send")}${t("Publish")}</a>`;
  const heading = title === "MAP" ? t("MAP: open registry for AI skills, patterns, and knowledge") : `${title} · MAP`;
  const description = options.description ?? t("Search, inspect, and install reusable AI skills, patterns, workflows, and knowledge.");
  const address = (path: string, locale: Locale) => new URL(localPath(path, locale), view.baseUrl).href;
  const canonical = options.canonical !== undefined ? address(options.canonical, t.locale) : undefined;
  const locales = Object.keys(LOCALES) as Locale[];
  // Absolute addresses, so that they keep their own language.
  const languages = html`<nav class="languages" aria-label="${t("Language")}">${locales.map((locale) => html`<a href="${address(options.here ?? view.path, locale)}" hreflang="${locale}" lang="${locale}" title="${LOCALES[locale]}" data-sync${locale === t.locale && html` aria-current="true"`}>${locale.toUpperCase()}</a>`)}</nav>`;
  const script = t.locale === "en" ? undefined : JSON.stringify(Object.fromEntries(SCRIPT_TEXTS.map((text) => [text, t(text)])));
  return localizeLinks(html`<!doctype html>
<html lang="${t.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading}</title>
<meta name="description" content="${description}">
${canonical === undefined
    ? html`<meta name="robots" content="noindex">`
    : html`<link rel="canonical" href="${canonical}">
${locales.map((locale) => html`<link rel="alternate" hreflang="${locale}" href="${address(options.canonical!, locale)}">`)}
<meta property="og:type" content="website">
<meta property="og:site_name" content="MAP">
<meta property="og:title" content="${heading}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${new URL("/assets/og.png", view.baseUrl).href}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f5f5f5" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#111111" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="stylesheet" href="/assets/style.css">
<script src="/assets/theme.js"></script>
<script src="/assets/app.js" type="module"></script>
</head>
<body${script !== undefined && html` data-texts="${script}"`}>
<a class="skip" href="#main">${t("Skip to content")}</a>
<header class="top">
  <a class="logo" href="/" aria-label="${t("MAP home")}"><span>MAP</span></a>
  <div class="actions">
    <button class="plain" type="button" data-theme-toggle aria-label="${t("Switch between light and dark")}">${icon("theme")}</button>
    ${languages}
    <a class="pill stars" href="${REPOSITORY_URL}"${view.stars !== undefined && html` title="GitHub: ${t.count(view.stars, "star")}" aria-label="GitHub, ${t.count(view.stars, "star")}"`}>${icon("github")}${view.stars !== undefined ? compact(view.stars) : "GitHub"}</a>
    ${publish}
    <button class="plain menu" type="button" data-menu aria-expanded="false" aria-controls="menu" aria-label="${t("Menu")}">${icon("menu")}</button>
  </div>
</header>
<div class="side" id="menu" data-side>
  <nav aria-label="${t("Main")}"><ul>
    ${item("/", "home", "Home")}
    ${item("/docs", "book", "Docs")}
    <li><a href="/docs/registry/api">${icon("reference")}API</a></li>
    <li><a href="/docs/trust/verification">${icon("policy")}${t("Verification")}</a></li>
    <li><a href="${REPOSITORY_URL}">${icon("github")}GitHub${icon("external")}</a></li>
  </ul></nav>
  ${options.side ?? html`<nav class="categories" aria-label="${t("Categories")}"><ul>${view.categories.map((category) => html`<li><a ${area(category.id)} href="/explore?category=${encodeURIComponent(category.id)}"${category.id === options.category && html` aria-current="page"`}>${category.name}<span class="count">${category.count}</span></a></li>`)}</ul></nav>`}
  ${languages}
  <div class="account">${account(view)}</div>
</div>
<div class="body">
<form class="search" role="search" action="/explore" data-search data-browse-form>
  ${icon("search")}
  <input type="search" name="q" value="${options.query ?? ""}" placeholder="${t("Search...")}" aria-label="${t("Search resources")}" autocomplete="off" maxlength="200" role="combobox" aria-expanded="false" aria-controls="suggestions" aria-autocomplete="list">
  <kbd data-shortcut hidden></kbd>
  <div class="suggestions" id="suggestions" role="listbox" aria-label="${t("Suggestions")}" hidden></div>
  <span class="visually-hidden" role="status" data-search-status></span>
</form>
<span class="visually-hidden" role="status" data-status></span>
<main id="main" class="panel" tabindex="-1">
${body}
</main>
</div>
</body>
</html>
`.text, t.locale);
}

export const date = (iso: string): Value => html`<time datetime="${iso}">${iso.slice(0, 10)}</time>`;

/** The path to the current page, shown as the header of the panel. The last entry is the page itself. */
export function breadcrumbs(parents: readonly { readonly label: string; readonly url?: string }[], current: string, t: Translate): Value {
  return html`<div class="bar"><nav class="crumbs" aria-label="${t("Breadcrumb")}"><ol>${parents.map(({ label, url }) => html`<li>${url !== undefined ? html`<a href="${url}">${label}</a>` : label}</li>`)}<li aria-current="page">${current}</li></ol></nav></div>`;
}
