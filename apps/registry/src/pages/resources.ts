/** Search and detail pages. */

import type { CheckResult, IndexedRelease, LinkFinding, LoadedRelease, SearchResult, Taxonomy, Trust, VerificationRecord } from "@missing-ai-patterns/core";
import { RESOURCE_TYPES, SORT_ORDERS, auditResource, isWithin, linkPage, resolveCategory, typeInfo } from "@missing-ai-patterns/core";
import type { IconName, Value } from "../html.ts";
import type { Translate } from "../i18n.ts";
import { TRANSLATE } from "../i18n.ts";
import { html, icon } from "../html.ts";
import { bodyOf, renderMarkdown } from "../markdown.ts";
import type { Listing } from "../registry.ts";
import { REPOSITORY_URL, area, breadcrumbs, date, publishGuideUrl } from "./layout.ts";

export interface SearchState {
  readonly q: string;
  readonly type: string;
  readonly category: string;
  readonly tag: string;
  readonly verified: boolean;
  readonly sort: string;
  readonly page: number;
}

export const PAGE_SIZE = 24;
const SORT_LABELS: Readonly<Record<string, { readonly label: string; readonly hint: string; readonly icon: IconName }>> = {
  relevance: { label: "Relevance", hint: "Best match first", icon: "search" },
  popular: { label: "Popular", hint: "Most votes first", icon: "heart" },
  newest: { label: "Newest", hint: "Last published first", icon: "star" },
  updated: { label: "Recently updated", hint: "Latest version first", icon: "clock" },
};

export const resourceUrl = (ref: string, version?: string): string => `/r/${ref}${version !== undefined ? `?version=${encodeURIComponent(version)}` : ""}`;

export function searchUrl(state: Partial<SearchState>): string {
  const query = new URLSearchParams();
  for (const key of ["q", "type", "category", "tag", "sort"] as const) if (state[key] !== undefined && state[key] !== "" && state[key] !== "relevance") query.set(key, state[key]);
  if (state.verified === true) query.set("verified", "1");
  if (state.page !== undefined && state.page > 1) query.set("page", String(state.page));
  const text = query.toString();
  return `/explore${text === "" ? "" : `?${text}`}`;
}

export const byline = (entry: Pick<Listing, "attribution">, t: Translate = TRANSLATE.en): string => (entry.attribution.mode === "anonymous" ? t("Anonymous") : (entry.attribution.name ?? t("Anonymous")));

/** How votes work on this site, and what the current visitor voted for. */
export interface Voting {
  readonly voted: ReadonlySet<string>;
  /** Set when votes are 👍 reactions on GitHub: the thread of each resource. */
  readonly threads?: ReadonlyMap<string, { readonly url: string }>;
  readonly signIn: boolean;
  /** Votes are kept on this computer, to try them while developing. */
  readonly preview?: boolean;
}

function voteButton(entry: Listing, voting: Voting, t: Translate): Value {
  const content = html`<span class="heart">${icon("heart")}</span><span class="votes"><span data-count>${entry.votes}</span></span>`;
  const thread = voting.threads?.get(entry.ref);
  // The button says why it cannot vote yet, instead of doing nothing.
  if (voting.preview !== true && voting.threads !== undefined && thread === undefined) return html`<button class="vote" type="button" data-vote-note="${t("Voting opens a few minutes after a resource is published")}" aria-label="${t("Vote for {name}", { name: entry.name })}">${content}</button>`;
  // Without sign-in on this site, people can still vote on GitHub.
  if (thread !== undefined && !voting.signIn) return html`<a class="vote" href="${thread.url}" title="${t("Vote on GitHub")}" aria-label="${t("Vote for {name} on GitHub, {votes} now", { name: entry.name, votes: entry.votes })}">${content}</a>`;
  return html`<button class="vote" type="button" data-vote="${entry.ref}"${voting.preview === true && html` title="${t("Local preview: this vote stays on your computer")}"`} aria-pressed="${voting.voted.has(entry.ref) ? "true" : "false"}" aria-label="${t("Vote for {name}", { name: entry.name })}">${content}</button>`;
}

/** The page of a curated resource in this repository. */
const sourceOf = (type: string, id: string): string => `${REPOSITORY_URL}/tree/main/.map/${typeInfo(type)!.dir}/${id}`;

export function card(entry: Listing, voting: Voting, taxonomy: Taxonomy, t: Translate): Value {
  const info = typeInfo(entry.type)!;
  const category = resolveCategory(taxonomy, entry.categories[0] ?? "");
  const command = `map add ${entry.ref}@${entry.version}`;
  return html`<li class="card">
  <div class="symbol">${icon(info.type as IconName)}</div>
  <h3><a href="${resourceUrl(entry.ref)}">${entry.name}</a>${entry.verified && icon("verified", t("Verified"))}</h3>
  <ul class="pills"><li>${t(info.type === "reference" ? "Reference" : info.label)}</li>${entry.deprecated ? html`<li class="warn">${t("Deprecated")}</li>` : category !== undefined && category.name !== t(info.label) && html`<li ${area(category.id)}>${category.name}</li>`}</ul>
  <p>${entry.description}</p>
  ${entry.attribution.mode !== "project" && html`<p class="quiet">${byline(entry, t)}</p>`}
  <div class="tools">
    ${entry.installable && html`<button class="plain" type="button" data-copy="${command}" title="${command}" aria-label="${t("Copy the install command of {name}", { name: entry.name })}">${icon("copy")}</button>`}
    ${(entry.origin === "curated" || entry.home !== undefined) && html`<a class="plain" href="${entry.home ?? sourceOf(entry.type, entry.ref.slice(entry.type.length + 1))}" title="${t("Source on GitHub")}" aria-label="${t("Source of {name} on GitHub", { name: entry.name })}">${icon("github")}</a>`}
  </div>
  ${voteButton(entry, voting, t)}
</li>`;
}

interface Option {
  readonly label: string;
  readonly url: string;
  readonly icon: IconName;
  readonly selected: boolean;
  readonly hint?: string;
  readonly count?: number;
}

/** A filter. Every choice is a link, so it also works without scripts. */
function filterMenu(name: string, symbol: IconName | undefined, options: readonly Option[]): Value {
  const current = options.find((option) => option.selected) ?? options[0]!;
  return html`<details class="menu" name="filter"><summary aria-label="${name}: ${current.label}">${symbol !== undefined && icon(symbol)}${current.label}${icon("down")}</summary>
<ul aria-label="${name}">${options.map((option) => html`<li><a href="${option.url}"${option.selected && html` aria-current="true"`}>${icon(option.icon)}<span>${option.label}${option.hint !== undefined && html`<small>${option.hint}</small>`}</span>${option.count !== undefined && html`<span class="count">${option.count}</span>`}${option.selected && icon("check")}</a></li>`)}</ul></details>`;
}

export function searchPage(state: SearchState, result: SearchResult<Listing>, options: { readonly taxonomy: Taxonomy; readonly listings: readonly Listing[]; readonly voting: Voting; readonly t: Translate }): Value {
  const { t, taxonomy, listings, voting } = options;
  const first = { ...state, page: 1 };
  const category = resolveCategory(taxonomy, state.category);
  const pages = Math.ceil(result.total / PAGE_SIZE);
  // Only a server with moderation can verify resources.
  const canVerify = voting.threads === undefined || listings.some((entry) => entry.verified);
  const filtered = state.q !== "" || state.tag !== "" || state.type !== "" || state.verified;
  const inCategory = category === undefined ? listings : listings.filter((entry) => entry.categories.some((id) => isWithin(resolveCategory(taxonomy, id)?.id ?? id, category.id)));
  // Counts describe the category, so they would mislead next to a search.
  const countable = state.q === "" && state.tag === "" && !state.verified;
  const types = RESOURCE_TYPES.filter((info) => listings.some((entry) => entry.type === info.type) || state.type === info.type).map((info): Option => ({
    label: t(info.plural),
    url: searchUrl({ ...first, type: info.type }),
    icon: info.type as IconName,
    selected: state.type === info.type,
    ...(countable ? { count: inCategory.filter((entry) => entry.type === info.type).length } : {}),
  }));
  const sorts = SORT_ORDERS.map((sort): Option => ({ label: t(SORT_LABELS[sort]!.label), hint: t(SORT_LABELS[sort]!.hint), icon: SORT_LABELS[sort]!.icon, url: searchUrl({ ...first, sort }), selected: sort === state.sort }));

  return html`
<h1 class="visually-hidden">${category?.name ?? t("All resources")}</h1>
<section aria-label="${t("Resources")}" data-swap="browse">
<div class="bar">
  <p aria-live="polite">${icon("copy")}${category !== undefined && html`<strong>${category.name}</strong> `}${t.count(result.total, "resource")}${state.tag !== "" && html` ${t("tagged {tag}", { tag: state.tag })}`}${filtered && html` <a href="${searchUrl({ category: state.category })}">${t("Clear filters")}</a>`}</p>
  <div class="filters">
    ${canVerify && html`<a class="toggle" href="${searchUrl({ ...first, verified: !state.verified })}"${state.verified && html` aria-current="true"`}>${icon("verified")}${t("Verified only")}</a>`}
    ${filterMenu(t("Type"), undefined, [{ label: t("All types"), url: searchUrl({ ...first, type: "" }), icon: "copy", selected: state.type === "", ...(countable ? { count: inCategory.length } : {}) }, ...types])}
    ${filterMenu(t("Sort by"), "sort", sorts)}
  </div>
</div>
<div class="results">
${result.partial && html`<p class="note">${t("No resource matches every word. These match some of them.")}</p>`}
${result.hits.length === 0
    ? html`<div class="empty"><p>${t("Nothing matches.")}</p><p><a href="/explore">${t("Clear search and filters")}</a> ${t("or")} <a href="${voting.threads === undefined ? "/publish" : publishGuideUrl(t.locale)}">${t("publish a resource")}</a>.</p></div>`
    : html`<ul class="grid">${result.hits.map(({ document }) => card(document, voting, taxonomy, t))}</ul>`}
${pages > 1 && html`<nav class="pages" aria-label="${t("Pages")}">${state.page > 1 && html`<a rel="prev" href="${searchUrl({ ...state, page: state.page - 1 })}">${t("Previous")}</a>`}<span>${t("Page {page} of {pages}", { page: state.page, pages })}</span>${state.page < pages && html`<a rel="next" href="${searchUrl({ ...state, page: state.page + 1 })}">${t("Next")}</a>`}</nav>`}
</div>
</section>`;
}

/** What the page shows of the files, whether they are stored here or stay with the author. */
export interface DetailContent {
  readonly files: readonly { readonly path: string; readonly size: number; readonly url: string }[];
  readonly main?: { readonly path: string; readonly text: string };
  readonly scripts: readonly string[];
  readonly findings: readonly LinkFinding[];
}

export function localContent({ release, resource }: LoadedRelease): DetailContent {
  const entrypoint = typeInfo(resource.manifest.type)!.entrypoint;
  const main = resource.files.find((file) => file.path === entrypoint) ?? resource.files.find((file) => file.path.endsWith(".md"));
  return {
    files: resource.files.map((file) => ({ path: file.path, size: file.content.length, url: `/r/${release.ref}/files/${file.path.split("/").map(encodeURIComponent).join("/")}?version=${encodeURIComponent(release.version)}` })),
    ...(main !== undefined ? { main: { path: main.path, text: main.content.toString("utf8") } } : {}),
    scripts: resource.files.filter((file) => file.executable || CODE.test(file.path)).map((file) => file.path),
    findings: auditResource(resource).findings.filter((finding) => finding.severity === "block" || finding.severity === "high" || finding.severity === "medium"),
  };
}

export function linkedContent(entry: IndexedRelease, text: string | undefined): DetailContent {
  const link = entry.link!;
  return {
    files: link.files.map((file) => ({ path: file.path, size: file.size, url: linkPage(link, file.path) })),
    ...(text !== undefined ? { main: { path: entry.manifest.entrypoint, text } } : {}),
    scripts: link.files.filter((file) => file.executable === true || CODE.test(file.path)).map((file) => file.path),
    findings: link.findings,
  };
}

const CODE = /\.(?:sh|bash|zsh|ps1|bat|cmd|py|js|mjs|cjs|ts|rb|pl)$/i;

export interface DetailInput {
  readonly listing: Listing;
  readonly entry: IndexedRelease;
  readonly content: DetailContent;
  readonly versions: readonly IndexedRelease[];
  readonly isRevoked: (version: string) => boolean;
  readonly trust: Trust;
  readonly record?: VerificationRecord;
  readonly checks: readonly CheckResult[];
  readonly related: readonly Listing[];
  readonly deprecation?: string;
  readonly voting: Voting;
  readonly taxonomy: Taxonomy;
  readonly exists: (ref: string) => boolean;
  readonly description: string;
  readonly t: Translate;
}

const STATUS_LABEL = { verified: "Verified", unverified: "Not verified", invalid: "Verification failed", revoked: "Revoked" } as const;
const CHECK_LABEL: Readonly<Record<CheckResult["status"], string>> = { pass: "Passed", review: "Needs review", fail: "Failed", "not-run": "Not done" };
const STATUS_TONE = { verified: "ok", unverified: "warn", invalid: "bad", revoked: "bad" } as const;
const CHECK_TONE: Readonly<Record<CheckResult["status"], string>> = { pass: "ok", review: "warn", fail: "bad", "not-run": "idle" };

export function copyable(command: string, t: Translate = TRANSLATE.en): Value {
  return html`<div class="command"><code>${command}</code><button type="button" class="plain" data-copy="${command}" aria-label="${t("Copy command")}">${icon("copy")}</button></div>`;
}

export function checkTable(checks: readonly CheckResult[], t: Translate = TRANSLATE.en): Value {
  return html`<div class="table" tabindex="0" role="region" aria-label="${t("Checks")}"><table><thead><tr><th>${t("Check")}</th><th>${t("Method")}</th><th>${t("Result")}</th></tr></thead><tbody>${checks.map((check) => html`<tr><td>${t(check.title)}${check.detail !== undefined && check.detail !== "" && html`<small>${t(check.detail)}</small>`}${check.acknowledged !== undefined && html`<small>${t("Reviewer:")} ${check.acknowledged}</small>`}</td><td><span class="tag ${check.method === "human" ? "human" : "info"}">${t(check.method === "human" ? "Person" : "Automated")}</span></td><td><span class="tag ${CHECK_TONE[check.status]}">${t(CHECK_LABEL[check.status])}</span></td></tr>`)}</tbody></table></div>`;
}

/** Scripts and sensitive findings, shown before the install command is used. */
export function capabilities({ scripts, findings }: DetailContent, t: Translate): Value {
  if (scripts.length === 0 && findings.length === 0) return "";
  return html`<section class="warning" aria-labelledby="inspect"><h2 id="inspect">${icon("alert")}${t("Inspect before use")}</h2>
${scripts.length > 0 && html`<p>${t("Contains code:")} ${scripts.slice(0, 12).map((path, index) => html`${index > 0 && ", "}<code>${path}</code>`)}${scripts.length > 12 && ` (+${scripts.length - 12})`}. ${t("MAP never runs it.")}</p>`}
${findings.length > 0 && html`<ul>${findings.slice(0, 20).map((finding) => html`<li>${finding.message} <code>${finding.file}${finding.line !== undefined ? `:${finding.line}` : ""}</code></li>`)}</ul><p>${t("Automated findings can be false positives, for example in security documentation.")}</p>`}</section>`;
}

/** Links between resources become registry pages. Other relative links stay plain text. */
function relativeLink(ref: string, file: string, files: ReadonlySet<string>, exists: (ref: string) => boolean, source: string | undefined) {
  return (target: string): string | undefined => {
    const path = target.split(/[?#]/)[0]!;
    const resolved = new URL(path, `https://x/${file}`).pathname.slice(1);
    if (!path.startsWith("/") && !path.startsWith("..") && files.has(resolved)) return `/r/${ref}/files/${resolved}`;
    if (source === undefined) return undefined;
    const { pathname } = new URL(path, `${source}/${file}`);
    const inStore = /\/blob\/main\/\.map\/(patterns|references|skills|knowledge|workflows)\/(.+?)\/?$/.exec(pathname);
    if (inStore !== null) {
      const type = RESOURCE_TYPES.find((info) => info.dir === inStore[1])!.type;
      if (exists(`${type}/${inStore[2]!}`)) return `/r/${type}/${inStore[2]!}`;
    }
    return new URL(path, `${source}/${file}`).href;
  };
}

/** The categories that contain a resource, from the widest to its own. */
function trail(categories: readonly string[], taxonomy: Taxonomy, t: Translate): { readonly label: string; readonly url: string }[] {
  const parts = (resolveCategory(taxonomy, categories[0] ?? "")?.id ?? "").split("/");
  const parents = parts.map((_, index) => resolveCategory(taxonomy, parts.slice(0, index + 1).join("/"))).filter((category) => category !== undefined);
  return [{ label: t("Home"), url: "/" }, ...parents.map((category) => ({ label: category.name, url: searchUrl({ category: category.id }) }))];
}

export function detailPage(input: DetailInput): Value {
  const { listing, entry, content, trust, versions, taxonomy, t } = input;
  const { manifest, link } = entry;
  const info = typeInfo(manifest.type)!;
  const pinned = `${entry.ref}@${entry.version}`;
  const { main } = content;
  const paths = new Set(link === undefined ? content.files.map((file) => file.path) : []);
  // Curated resources live in this repository, so their relative links have a source page.
  const source = link !== undefined ? linkPage(link).replace("/tree/", "/blob/") : entry.origin === "curated" ? `${REPOSITORY_URL}/blob/main/.map/${info.dir}/${manifest.id}` : undefined;
  const readme = main === undefined ? undefined : renderMarkdown(bodyOf(main.text), { resolve: relativeLink(entry.ref, main.path, paths, input.exists, source) });
  const repository = manifest.source !== undefined && /^https:\/\//.test(manifest.source) && URL.canParse(manifest.source) ? manifest.source : undefined;
  const revoked = trust.status === "revoked";
  const status = html`<span class="tag ${STATUS_TONE[trust.status]}">${icon(trust.status === "verified" ? "verified" : "alert")}${t(STATUS_LABEL[trust.status])}</span>`;

  return html`
${breadcrumbs(trail(manifest.categories, taxonomy, t), manifest.name, t)}
<article class="detail">
<header class="hero">
  <div class="symbol">${icon(info.type as IconName)}</div>
  <div class="intro">
    <h1>${manifest.name}</h1>
    <p class="lead">${input.description}</p>
    <ul class="pills"><li class="bare"><a href="#verification">${status}</a></li><li><a href="${searchUrl({ type: info.type })}">${t(info.label)}</a></li><li>v${entry.version}</li>${manifest.license !== undefined && html`<li>${licenseName(manifest.license, t)}</li>`}</ul>
    <p class="by">${entry.attribution.mode === "github" && entry.attribution.url !== undefined ? html`<a href="${entry.attribution.url}" rel="noopener nofollow ugc">${byline(entry, t)}</a> ${t("on GitHub")}` : byline(entry, t)}${entry.attribution.mode === "name" && html` <span class="quiet">${t("(name not confirmed)")}</span>`} · ${t(link !== undefined ? "Last changed" : "Published")} ${date(entry.publishedAt)}</p>
  </div>
  <div class="row">${voteButton(listing, input.voting, t)}${source !== undefined && html`<a class="button" href="${source.replace("/blob/", "/tree/")}">${icon("github")}${t("Source")}</a>`}</div>
</header>
${revoked && html`<section class="warning danger" role="alert"><h2>${icon("alert")}${t("Do not use this version")}</h2><p>${t("This version was {reason}", { reason: trust.reason })}</p></section>`}
${(input.deprecation !== undefined || manifest.lifecycle.status === "deprecated") && html`<section class="warning"><h2>${icon("alert")}${t("Deprecated")}</h2><p>${input.deprecation ?? t("The author no longer recommends this resource.")}</p></section>`}
<div class="columns">
<div class="content">
  ${link !== undefined && html`<p class="note">${t("This skill stays in its author's repository. MAP points to one exact version and does not keep a copy.")}${!link.installable && html` ${manifest.license === undefined ? t("The author states no license, so MAP does not show or install it. Get it from the author.") : t("Its license does not allow MAP to show or install it, so get it from the author.")}`}${link.installable && main === undefined && html` ${t("GitHub did not answer, so the content is not shown now.")}`}</p>`}
  ${!revoked && capabilities(content, t)}
  ${readme !== undefined && html`<section class="box"><h2>${icon("book")}${main!.path}${t.locale !== "en" && html`<span class="tag idle">${t("In English")}</span>`}</h2><div class="prose"${t.locale !== "en" && html` lang="en"`}>${readme.html}</div></section>`}
  <section class="box"><h2 id="files">${icon("specification")}${t("Files")}</h2><ul class="files">${content.files.map((file) => html`<li><a href="${file.url}"${link !== undefined && html` rel="noopener nofollow ugc"`}>${file.path}</a><span>${size(file.size)}</span></li>`)}</ul></section>
  <section class="box"><h2 id="verification">${icon("policy")}${t("Verification")}${status}</h2><div class="stack">
    <p>${input.record !== undefined && trust.status === "verified" ? html`${t("Reviewed by {reviewer} under policy {policy}", { reviewer: input.record.reviewer, policy: input.record.policyVersion })}, ${date(input.record.reviewedAt)}` : t(`${trust.reason.charAt(0).toUpperCase()}${trust.reason.slice(1)}`)}. ${t("Verification applies to this version only and does not guarantee safety.")} <a href="/docs/trust/verification">${t("How it works")}</a></p>
    ${checkTable(input.record !== undefined && trust.status === "verified" ? input.record.checks : input.checks, t)}
    <p class="quiet">${t("Content digest")} <code class="break">${entry.integrity}</code></p>
  </div></section>
  <section class="box"><h2 id="versions">${icon("sort")}${t("Versions")}</h2><ul class="files">${versions.map((version) => html`<li><span><a href="${resourceUrl(entry.ref, version.version)}"${version.version === entry.version && html` aria-current="true"`}>${version.version}</a>${input.isRevoked(version.version) && html` <span class="tag bad">${t("Revoked")}</span>`}</span><span>${date(version.publishedAt)}</span></li>`)}</ul></section>
  ${input.related.length > 0 && html`<section><h2 id="related">${t("Related")}</h2><ul class="grid">${input.related.map((other) => card(other, input.voting, taxonomy, t))}</ul></section>`}
</div>
<aside aria-label="${t("Details")}">
  ${!revoked && link?.installable !== false && html`<section class="box"><h2>${icon("reference")}${t("Install")}</h2>${copyable(`map add ${pinned}`, t)}</section>`}
  <section class="box"><h2>${t("Details")}</h2><dl>
    <dt>${t("Status")}</dt><dd><a class="bare" href="#verification">${status}</a></dd>
    <dt>${t("Version")}</dt><dd><a href="#versions">${entry.version}</a></dd>
    <dt>${t("License")}</dt><dd>${licenseName(manifest.license, t)}</dd>
    <dt>${t("Categories")}</dt><dd>${manifest.categories.map((id) => resolveCategory(taxonomy, id)).map((category, index) => category !== undefined && html`${index > 0 && " "}<a ${area(category.id)} href="${searchUrl({ category: category.id })}">${category.name}</a>`)}</dd>
    ${manifest.tags.length > 0 && html`<dt>${t("Tags")}</dt><dd>${manifest.tags.map((tag, index) => html`${index > 0 && ", "}<a href="${searchUrl({ tag })}">${tag}</a>`)}</dd>`}
    ${manifest.dependencies.length > 0 && html`<dt>${t("Depends on")}</dt><dd>${manifest.dependencies.map((dependency, index) => html`${index > 0 && ", "}<a href="${resourceUrl(dependency.ref)}">${dependency.ref}</a> ${dependency.range}`)}</dd>`}
    ${manifest.compatibility !== undefined && html`<dt>${t("Compatibility")}</dt><dd>${manifest.compatibility}</dd>`}
    ${source === undefined && repository !== undefined && html`<dt>${t("Source")}</dt><dd><a href="${repository}" rel="noopener nofollow ugc">${new URL(repository).hostname}</a> <span class="quiet">${t("(stated by the author)")}</span></dd>`}
    <dt>${t("Report")}</dt><dd><a href="${input.voting.threads === undefined ? `/report/${entry.ref}` : `${REPOSITORY_URL}/issues/new?${new URLSearchParams({ title: `Problem with ${pinned}` })}`}">${t("Report a problem")}</a></dd>
  </dl></section>
</aside>
</div>
</article>`;
}

/** "LicenseRef-Custom" is how SPDX names a license that is not on its list. */
const licenseName = (license: string | undefined, t: Translate): string => (license === undefined ? t("Not stated") : license === "LicenseRef-Custom" ? t("The author's own terms") : license);

export function filePage(entry: IndexedRelease, path: string, content: Buffer, taxonomy: Taxonomy, t: Translate): Value {
  const text = content.includes(0) ? undefined : content.toString("utf8");
  return html`${breadcrumbs([...trail(entry.manifest.categories, taxonomy, t), { label: `${entry.manifest.name} ${entry.version}`, url: resourceUrl(entry.ref, entry.version) }], path, t)}<article><h1 class="small">${path}</h1>${text === undefined ? html`<p>${t("This is a binary file ({size}).", { size: size(content.length) })}</p>` : html`<pre class="source" tabindex="0"><code>${text}</code></pre>`}</article>`;
}

const size = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);

