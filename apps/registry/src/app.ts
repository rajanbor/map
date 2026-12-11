/** HTTP application: the v1 API, website pages, and static assets. */

import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import type { IndexedRelease, SearchResult, SortOrder, VerificationRecord } from "@missing-ai-patterns/core";
import { SORT_ORDERS, isVersion, normalizeType, parseRef, relatedResources, resolveCategory, withoutChecks } from "@missing-ai-patterns/core";
import type { Account } from "./auth.ts";
import { Auth, DEV_ACCOUNTS } from "./auth.ts";
import type { Config } from "./config.ts";
import { Database } from "./db.ts";
import { Docs, docsUrl } from "./docs.ts";
import { HttpError, notFound, readForm, readJson, redirect, safeReturnPath, securityHeaders, sendHtml, sendJson } from "./http.ts";
import { escapeHtml } from "./html.ts";
import type { Locale } from "./i18n.ts";
import { LOCALES, TRANSLATE, isLocale, localPath } from "./i18n.ts";
import type { LIMITS } from "./limits.ts";
import { ClientHasher, RateLimiter } from "./limits.ts";
import type { View } from "./pages/layout.ts";
import { page, publishGuideUrl } from "./pages/layout.ts";
import { queuePage, resourceModerationPage, reviewPage } from "./pages/moderation.ts";
import { REPORT_REASONS, errorPage, mySubmissionsPage, publishPage, reportPage, signInPage, statusPage } from "./pages/publish.ts";
import type { SearchState, Voting } from "./pages/resources.ts";
import { PAGE_SIZE, byline, detailPage, filePage, linkedContent, localContent, resourceUrl, searchPage, searchUrl } from "./pages/resources.ts";
import type { Listing } from "./registry.ts";
import { Registry } from "./registry.ts";
import type { Snapshot } from "./repository.ts";
import { REPOSITORY_URL, Repository } from "./repository.ts";
import { Submissions } from "./submissions.ts";
import type { Catalog, TranslationIndex } from "./translations.ts";
import { readTranslations, translateCatalog } from "./translations.ts";

export interface App {
  readonly server: Server;
  readonly registry: Registry;
  readonly submissions: Submissions;
  readonly db: Database;
  /** Answers one request. For hosts that bring their own HTTP server. */
  handle(request: IncomingMessage, response: ServerResponse): Promise<void>;
  close(): Promise<void>;
}

interface Context {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly url: URL;
  readonly segments: readonly string[];
  readonly client: string;
  readonly account: Account | undefined;
  readonly view: View;
  readonly github: Snapshot;
}

const MAX_PAGE = 100;
/** One voter stands for whoever uses this computer. */
function previewVoter(db: Database): number {
  db.run("INSERT INTO accounts (id, github_id, login, created_at) VALUES (1, 1, 'preview', ?) ON CONFLICT DO NOTHING", new Date().toISOString());
  return 1;
}
const countsOf = (threads: Snapshot["threads"]): Map<string, number> => new Map([...threads].map(([ref, thread]) => [ref, thread.votes]));

export async function createApp(settings: Config, options: { readonly fetch?: typeof globalThis.fetch; readonly log?: (line: string) => void; readonly assets?: ReadonlyMap<string, Asset>; /** Where file modes are lost: the executable files in `.map/`. */ readonly executables?: ReadonlySet<string> } = {}): Promise<App> {
  // Without submissions nothing has to be kept, and earlier local data must not appear.
  const config: Config = settings.submissions ? settings : { ...settings, dataDir: await mkdtemp(join(tmpdir(), "map-registry-")) };
  const fetch = options.fetch ?? globalThis.fetch;
  const log = options.log ?? ((line: string) => console.error(line));
  const db = await Database.open(config.submissions ? join(config.dataDir, "registry.db") : config.previewVotes ? join(settings.dataDir, "preview-votes.db") : ":memory:");
  const previewAccount = config.previewVotes ? previewVoter(db) : undefined;
  const registry = new Registry(config, db, options.executables);
  await registry.sync();
  const repository = new Repository({ fetch, log, ...(config.githubToken !== undefined ? { token: config.githubToken } : {}) });
  const auth = new Auth(config, db, fetch);
  const submissions = new Submissions(config, db, registry, fetch);
  await submissions.resume();
  const translations = new Map<Locale, TranslationIndex>();
  for (const locale of Object.keys(LOCALES) as Locale[]) {
    const index = await readTranslations(config.contentRoot, locale);
    if (index !== undefined) translations.set(locale, index);
  }
  const docs = await Docs.load(config.contentRoot, translations);
  const catalogs = new Map<Locale, { readonly listings: readonly Listing[]; readonly catalog: Catalog }>();
  /** The catalog in a language. Built again after the registry index changed. */
  const catalogIn = (locale: Locale): Catalog => {
    const known = catalogs.get(locale);
    if (known !== undefined && known.listings === registry.listings) return known.catalog;
    const catalog = translateCatalog(registry, translations.get(locale), locale);
    catalogs.set(locale, { listings: registry.listings, catalog });
    return catalog;
  };
  const assets = options.assets ?? (await loadAssets());
  const limiter = new RateLimiter();
  const hasher = new ClientHasher();

  function limit(context: Context, name: keyof typeof LIMITS): void {
    const wait = limiter.hit(name, context.client);
    if (wait === 0) return;
    context.response.setHeader("retry-after", String(wait));
    throw new HttpError(429, "rate_limited", `Too many requests. Try again in ${wait} seconds.`);
  }

  const votesOf = (account: { readonly id: number } | undefined): ReadonlySet<string> => (account === undefined ? new Set() : new Set(db.all("SELECT ref FROM votes WHERE account_id = ?", account.id).map((row) => String(row["ref"]))));
  // Pages without a database are cached for everyone, so they never show one person's votes.
  const votingOf = ({ account, github }: Context): Voting => (config.submissions ? { voted: votesOf(account), signIn: true } : previewAccount !== undefined ? { voted: votesOf({ id: previewAccount }), signIn: true, threads: github.threads, preview: true } : { voted: new Set(), signIn: auth.available, threads: github.threads });
  const voteCount = (ref: string): number => Number(db.get("SELECT COUNT(*) AS count FROM votes WHERE ref = ?", ref)!["count"]);

  // --- shared lookups -------------------------------------------------------------

  function searchState(query: URLSearchParams, strict: boolean): SearchState {
    const problem = (message: string) => {
      if (strict) throw new HttpError(400, "invalid_parameter", message);
    };
    const type = query.get("type") ?? "";
    const normalized = type === "" ? "" : normalizeType(type);
    if (normalized === undefined) problem(`Unknown type '${type}'`);
    const category = query.get("category") ?? "";
    if (category !== "" && resolveCategory(registry.taxonomy, category) === undefined) problem(`Unknown category '${category}'`);
    const sort = query.get("sort") ?? "relevance";
    if (!(SORT_ORDERS as readonly string[]).includes(sort)) problem(`Unknown sort '${sort}'. Use ${SORT_ORDERS.join(", ")}.`);
    const pageNumber = Number(query.get("page") ?? 1);
    return {
      q: (query.get("q") ?? "").slice(0, 200),
      type: normalized ?? "",
      category,
      tag: (query.get("tag") ?? "").slice(0, 64),
      verified: ["1", "true"].includes(query.get("verified") ?? ""),
      sort: (SORT_ORDERS as readonly string[]).includes(sort) ? sort : "relevance",
      page: Number.isSafeInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1,
    };
  }

  const runSearch = (catalog: Catalog, state: SearchState, limitTo: number, offset: number): SearchResult<Listing> =>
    catalog.search.search({
      text: state.q,
      ...(state.type !== "" ? { type: state.type } : {}),
      ...(state.category !== "" ? { category: state.category } : {}),
      ...(state.tag !== "" ? { tag: state.tag } : {}),
      verified: state.verified,
      sort: state.sort as SortOrder,
      limit: limitTo,
      offset,
    });

  /** Splits `<type>/<id…>[/<action>[/<argument>]]`. Ids are 1 or 2 segments. */
  function locate(segments: readonly string[]): { readonly ref: string; readonly rest: readonly string[] } {
    const known = new Set(registry.reader.refs());
    for (const length of [3, 2]) {
      const ref = segments.slice(0, length).join("/");
      if (segments.length >= length && known.has(ref)) return { ref, rest: segments.slice(length) };
    }
    throw notFound("This resource does not exist or is not published");
  }

  function pick(ref: string, version: string | null): IndexedRelease {
    const entry = version === null ? registry.reader.latest(ref) : registry.reader.versions(ref).find((candidate) => candidate.version === version);
    if (entry === undefined) throw notFound(`${ref} has no version ${version ?? ""}`);
    return entry;
  }

  const summary = (entry: Listing) => ({
    ref: entry.ref,
    type: entry.type,
    name: entry.name,
    description: entry.description,
    version: entry.version,
    categories: entry.categories,
    tags: entry.tags,
    author: byline(entry),
    attribution: entry.attribution,
    trust: registry.reader.trust(registry.reader.latest(entry.ref)!).status,
    deprecated: entry.deprecated,
    votes: entry.votes,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    url: new URL(resourceUrl(entry.ref), config.baseUrl).href,
  });

  function saveReport(ref: string, reason: string, detail: string): void {
    if (REPORT_REASONS[reason] === undefined) throw new HttpError(422, "invalid_report", `Choose a reason: ${Object.keys(REPORT_REASONS).join(", ")}`);
    const text = detail.trim();
    if (text.length < 10 || text.length > 2000) throw new HttpError(422, "invalid_report", "Describe the problem in 10 to 2000 characters");
    db.run("INSERT INTO reports (ref, reason, detail, created_at) VALUES (?, ?, ?, ?)", ref, reason, text, new Date().toISOString());
  }

  const recordOf = (ref: string, version: string): VerificationRecord | undefined =>
    (registry.reader.index.verifications as readonly VerificationRecord[]).find((record) => record.ref === ref && record.version === version);

  // --- API ------------------------------------------------------------------------

  async function api(context: Context): Promise<void> {
    const { request, response, url, account } = context;
    const [, area, ...rest] = context.segments;
    const { method } = request;
    const data = (status: number, value: unknown, extra: Record<string, unknown> = {}) => sendJson(response, status, { data: value, ...extra });

    if (area === "session" && rest.length === 0 && method === "GET") {
      const signedIn = { signedIn: account !== undefined, login: account?.login ?? null };
      if (account?.githubToken === undefined) return data(200, signedIn);
      limit(context, "read");
      try {
        const voted = await repository.votesOf(account.githubToken);
        return data(200, { ...signedIn, votes: voted.flatMap((ref) => (registry.listing(ref) === undefined ? [] : [{ ref, votes: registry.listing(ref)!.votes }])) });
      } catch (error) {
        if (error instanceof HttpError && error.status === 401) auth.clear(response);
        throw error;
      }
    }

    if (area === "submissions") {
      if (method === "POST" && rest.length === 0) {
        limit(context, "submit");
        const input = await readJson(request);
        // A filled hidden field means an automated form filler.
        if (typeof input["website"] === "string" && input["website"] !== "") throw new HttpError(422, "invalid_submission", "The submission was not accepted");
        const { submission, token } = await submissions.submit(input, account);
        return data(201, { id: submission.id, ref: submission.ref, version: submission.version, state: submission.state, statusUrl: new URL(`/submissions/status/${token}`, config.baseUrl).href, checks: submission.checks });
      }
      throw method === "POST" || method === "GET" ? notFound() : new HttpError(405, "method_not_allowed", "Method not allowed");
    }

    if (method === "GET" && rest.length === 0 && (area === "search" || area === "resources")) {
      limit(context, "search");
      const state = searchState(url.searchParams, true);
      const integer = (name: string, fallback: number, max: number) => {
        const text = url.searchParams.get(name);
        if (text === null) return fallback;
        const value = Number(text);
        if (!/^\d+$/.test(text) || value > max) throw new HttpError(400, "invalid_parameter", `${name} must be a whole number up to ${max}`);
        return value;
      };
      const size = Math.max(1, integer("limit", 20, MAX_PAGE));
      const offset = integer("offset", 0, 1_000_000);
      const lang = url.searchParams.get("lang") ?? "en";
      if (!isLocale(lang)) throw new HttpError(400, "invalid_parameter", `Unknown language '${lang}'. Use ${Object.keys(LOCALES).join(", ")}.`);
      const result = runSearch(catalogIn(lang), state, size, offset);
      return data(200, result.hits.map(({ document }) => summary(document)), { pagination: { total: result.total, limit: size, offset }, partial: result.partial });
    }

    if (area === "resources") {
      const { ref, rest: tail } = locate(rest);
      const [action, argument] = tail;
      if (action === "votes" && tail.length === 1) {
        if (method !== "POST") throw new HttpError(405, "method_not_allowed", "Use POST");
        const voter = account?.id ?? previewAccount;
        if (voter === undefined) throw new HttpError(401, "sign_in_required", "Sign in to vote");
        limit(context, "vote");
        const { voted } = await readJson(request);
        if (typeof voted !== "boolean") throw new HttpError(400, "invalid_parameter", "voted must be true or false");
        if (account?.githubToken !== undefined) {
          const votes = await repository.vote(ref, voted, account.githubToken);
          registry.setVotes(countsOf((await repository.snapshot()).threads));
          return data(200, { ref, voted, votes });
        }
        // Setting a state rather than toggling keeps repeated requests harmless.
        if (voted) db.run("INSERT INTO votes (account_id, ref, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", voter, ref, new Date().toISOString());
        else db.run("DELETE FROM votes WHERE account_id = ? AND ref = ?", voter, ref);
        registry.reindex();
        return data(200, { ref, voted, votes: voteCount(ref) });
      }
      if (action === "reports" && tail.length === 1) {
        if (method !== "POST") throw new HttpError(405, "method_not_allowed", "Use POST");
        limit(context, "report");
        const input = await readJson(request);
        saveReport(ref, String(input["reason"] ?? ""), String(input["detail"] ?? ""));
        return data(201, { received: true });
      }
      if (method !== "GET") throw new HttpError(405, "method_not_allowed", "Use GET");
      limit(context, "read");
      const { reader } = registry;
      const versionInfo = (entry: IndexedRelease) => ({ version: entry.version, integrity: entry.integrity, publishedAt: entry.publishedAt, trust: reader.trust(entry) });
      if (action === undefined) {
        const entry = pick(ref, url.searchParams.get("version"));
        return data(200, { ...summary(registry.listing(ref)!), version: entry.version, manifest: entry.manifest, integrity: entry.integrity, publishedAt: entry.publishedAt, trust: reader.trust(entry) });
      }
      if (action === "versions" && argument === undefined) return data(200, reader.versions(ref).map(versionInfo));
      if (action === "versions" && tail.length === 2) {
        const linked = reader.versions(ref).find((entry) => entry.version === argument && entry.link !== undefined);
        // The files of a linked skill are downloaded from its author, at the commit in `link`.
        if (linked !== undefined && !reader.isRevoked(ref, linked.version)) return sendJson(response, 200, withoutChecks(linked));
        const loaded = isVersion(argument!) ? await registry.read(ref, argument!) : undefined;
        if (loaded === undefined) throw notFound(`${ref}@${argument} is not available`);
        // The release itself, not an envelope: clients check it against its digest.
        response.setHeader("cache-control", "public, max-age=3600");
        return sendJson(response, 200, loaded.release);
      }
      if (action === "verification" && tail.length === 1) {
        const entry = pick(ref, url.searchParams.get("version"));
        const record = recordOf(ref, entry.version);
        return data(200, { ref, version: entry.version, integrity: entry.integrity, trust: reader.trust(entry), record: record ?? null });
      }
    }
    throw notFound();
  }

  // --- pages ----------------------------------------------------------------------

  async function pages(context: Context): Promise<void> {
    const { request, response, url, segments, account, view } = context;
    const { t } = view;
    const catalog = catalogIn(t.locale);
    const [first = "", ...rest] = segments;
    const get = request.method === "GET" || request.method === "HEAD";
    const post = request.method === "POST";
    const show = (title: string, body: Parameters<typeof page>[2], settings: Parameters<typeof page>[3] & { status?: number } = {}) => sendHtml(response, settings.status ?? 200, page(view, title, body, settings));

    if (get && (first === "" || first === "explore") && rest.length === 0) {
      limit(context, "search");
      const state = searchState(url.searchParams, false);
      const result = runSearch(catalog, state, PAGE_SIZE, (state.page - 1) * PAGE_SIZE);
      const category = resolveCategory(catalog.taxonomy, state.category);
      return show(category?.name ?? "MAP", searchPage(state, result, { taxonomy: catalog.taxonomy, listings: catalog.listings, voting: votingOf(context), t }), {
        here: `${url.pathname}${url.search}`,
        query: state.q,
        ...(category !== undefined ? { category: category.id } : {}),
        // Searches and filtered lists only repeat these pages.
        ...(state.q === "" && state.tag === "" && state.type === "" && !state.verified ? { canonical: searchUrl({ category: category?.id ?? "", page: state.page }).replace(/^\/explore$/, "/") } : {}),
      });
    }

    if (get && first === "r") {
      limit(context, "read");
      const { ref, rest: tail } = locate(rest);
      const entry = pick(ref, url.searchParams.get("version"));
      // A revoked version keeps its page, so that people learn why, but not its files.
      if (entry.link !== undefined && tail.length > 0) throw notFound("The files of this skill are in its author's repository");
      const loaded = entry.link === undefined ? await registry.store.read(ref, entry.version) : undefined;
      if (loaded !== undefined && tail[0] === "files" && tail.length > 1) {
        const path = tail.slice(1).join("/");
        const file = loaded.resource.files.find((candidate) => candidate.path === path);
        if (file === undefined || registry.reader.isRevoked(ref, entry.version)) throw notFound("File not found");
        return show(path, filePage(entry, path, file.content, catalog.taxonomy, t));
      }
      if (tail.length > 0) throw notFound();
      const listing = registry.listing(ref)!;
      const description = catalog.describe(ref, entry.version, entry.manifest.description);
      const deprecation = submissions.deprecation(ref);
      const record = recordOf(ref, entry.version);
      const body = detailPage({
        listing,
        entry,
        content: loaded !== undefined ? localContent(loaded) : linkedContent(entry, await registry.preview(entry, fetch)),
        versions: registry.reader.versions(ref),
        isRevoked: (version) => registry.reader.isRevoked(ref, version),
        trust: registry.reader.trust(entry),
        ...(record !== undefined ? { record } : {}),
        checks: loaded !== undefined ? submissions.checksFor(loaded.resource) : entry.link!.checks ?? [],
        related: relatedResources(catalog.listings, ref, entry.manifest.related, 4),
        ...(deprecation !== undefined ? { deprecation } : {}),
        voting: votingOf(context),
        taxonomy: catalog.taxonomy,
        exists: (target) => registry.listing(target) !== undefined,
        description,
        t,
      });
      return show(entry.manifest.name, body, { description, canonical: resourceUrl(ref) });
    }

    if (get && first === "docs") {
      const found = docs.page(rest.join("/"), t);
      if (found === undefined) throw notFound("This documentation page does not exist");
      return show(found.title, found.body, { side: found.side, canonical: docsUrl(rest.join("/")) });
    }

    if (get && first === "publish" && rest.length === 0) {
      if (!config.submissions) return redirect(response, publishGuideUrl(t.locale), 302);
      return show("Publish", publishPage(view, registry.taxonomy));
    }

    if (get && first === "submissions") {
      if (rest[0] === "status" && rest.length === 2) {
        limit(context, "read");
        const submission = submissions.byToken(rest[1]!);
        if (submission === undefined) throw notFound("Submission not found");
        return show("Submission", statusPage(submission, submissions.events({ submissionId: submission.id }), url.searchParams.has("new")));
      }
      if (account === undefined) return redirect(response, `/sign-in?return=${encodeURIComponent(view.path)}`);
      if (rest.length === 0) return show("Your submissions", mySubmissionsPage(submissions.ofAccount(account.id)));
      const submission = submissions.ofAccount(account.id).find((candidate) => candidate.id === rest[0]);
      if (submission === undefined || rest.length !== 1) throw notFound("Submission not found");
      return show("Submission", statusPage(submission, submissions.events({ submissionId: submission.id }), false));
    }

    if (first === "report") {
      const { ref, rest: tail } = locate(rest);
      if (tail.length > 0) throw notFound();
      if (get) return show("Report", reportPage(ref, url.searchParams.has("sent")));
      if (post) {
        limit(context, "report");
        const form = await readForm(request);
        if ((form.get("website") ?? "") === "") saveReport(ref, form.get("reason") ?? "", form.get("detail") ?? "");
        return redirect(response, `/report/${ref}?sent`);
      }
    }

    if (get && first === "sign-in" && rest.length === 0) {
      return show(t("Sign in"), signInPage(view, safeReturnPath(url.searchParams.get("return")), config.github !== undefined, config.devLogin ? DEV_ACCOUNTS : []));
    }
    if (first === "auth") return signIn(context, rest.join("/"));
    if (first === "moderation") return moderation(context, rest);
    throw request.method === "GET" || request.method === "HEAD" ? notFound() : new HttpError(405, "method_not_allowed", "Method not allowed");
  }

  async function signIn(context: Context, action: string): Promise<void> {
    const { request, response, url } = context;
    const post = request.method === "POST";
    if (action === "sign-out" && post) {
      await auth.signOut(request, response);
      return redirect(response, "/");
    }
    limit(context, "signIn");
    if (action === "github" && post) {
      const form = await readForm(request);
      return redirect(response, auth.startGitHub(response, safeReturnPath(form.get("return"))));
    }
    if (action === "github/callback" && request.method === "GET") {
      return redirect(response, safeReturnPath(await auth.finishGitHub(request, response, url.searchParams)));
    }
    if (action === "dev" && post && config.devLogin) {
      const form = await readForm(request);
      const found = DEV_ACCOUNTS.find((candidate) => candidate.login === form.get("login"));
      if (found === undefined) throw notFound();
      auth.signIn(response, found.githubId, found.login);
      return redirect(response, safeReturnPath(form.get("return")));
    }
    throw notFound();
  }

  async function moderation(context: Context, segments: readonly string[]): Promise<void> {
    const { request, response, url, account, view } = context;
    // The same answer for everyone else, so the pages are not advertised.
    if (account?.moderator !== true) throw notFound();
    const show = (title: string, body: Parameters<typeof page>[2]) => sendHtml(response, 200, page(view, title, body));
    const get = request.method === "GET";
    const [area, ...rest] = segments;

    if (area === undefined && get) {
      const unverified = registry.reader.refs().map((ref) => registry.reader.latest(ref)!).filter((entry) => entry.link === undefined && !["verified", "revoked"].includes(registry.reader.trust(entry).status));
      return show("Moderation", queuePage(submissions.inState("in-review"), db.all("SELECT * FROM reports WHERE resolved = 0 ORDER BY id LIMIT 200"), unverified));
    }
    if (area === "reports" && rest.length === 1 && !get) {
      if (db.run("UPDATE reports SET resolved = 1 WHERE id = ?", Number(rest[0])) === 0) throw notFound();
      return redirect(response, "/moderation");
    }
    if (area === "submissions" && rest.length === 1) {
      const submission = submissions.get(rest[0]!);
      if (get) return show("Review", reviewPage(submission, submissions.events({ submissionId: submission.id })));
      const form = await readForm(request);
      const decision = form.get("decision");
      if (decision === "publish") await submissions.publish(submission.id, form.get("note") ?? "", account);
      else if (decision === "changes-requested" || decision === "rejected") submissions.decide(submission.id, decision, form.get("note") ?? "", account);
      else throw new HttpError(422, "invalid_decision", "Choose a decision");
      return redirect(response, `/moderation/submissions/${submission.id}`);
    }
    if (area === "resources") {
      // Quarantined versions are hidden from the public index, so look at every release.
      const action = !get ? rest.at(-1) : undefined;
      const ref = (get ? rest : rest.slice(0, -1)).join("/");
      parseRef(ref);
      // Linked skills are managed in .map/links, so there is nothing to moderate here.
      const all = registry.isLinked(ref) ? [] : registry.allVersions(ref);
      if (all.length === 0) throw notFound(`${ref} is not published`);
      if (get) {
        const version = url.searchParams.get("version") ?? registry.reader.latest(ref)?.version ?? all[0]!.version;
        const entry = all.find((candidate) => candidate.version === version);
        if (entry === undefined) throw notFound(`${ref} has no version ${version}`);
        const loaded = await registry.store.read(ref, version);
        return show(ref, resourceModerationPage({
          entry, ref, version, versions: all.map((candidate) => candidate.version), trust: registry.reader.trust(entry), checks: submissions.checksFor(loaded.resource),
          flags: submissions.flags(ref), events: submissions.events({ ref }), canSign: config.signing !== undefined, deprecation: submissions.deprecation(ref),
        }));
      }
      const form = await readForm(request);
      const version = form.get("version") ?? "";
      const text = (name: string) => form.get(name) ?? "";
      if (action === "verify") {
        if (text("confirm") !== "1") throw new HttpError(422, "invalid_review", "Confirm that you read every file");
        const acknowledgements = Object.fromEntries([...form].filter(([key]) => key.startsWith("ack:")).map(([key, value]) => [key.slice(4), value]));
        await submissions.verify(ref, version, { functionalNotes: text("functionalNotes"), securityNotes: text("securityNotes"), acknowledgements }, account);
      } else if (action === "flag") {
        const flag = text("action");
        if (flag !== "quarantine" && flag !== "revoke" && flag !== "restore") throw new HttpError(422, "invalid_decision", "Choose an action");
        submissions.flag(ref, version, flag, text("reason"), account);
      } else if (action === "deprecate") submissions.deprecate(ref, text("reason"), account);
      else throw notFound();
      return redirect(response, `/moderation/resources/${ref}?version=${encodeURIComponent(version)}`);
    }
    throw notFound();
  }

  // --- dispatch -------------------------------------------------------------------

  /** Browsers send Origin with cross-site writes. Command-line clients send neither header. */
  function assertSameOrigin(request: IncomingMessage): void {
    const { origin } = request.headers;
    const site = request.headers["sec-fetch-site"];
    const foreign = origin !== undefined ? origin !== config.baseUrl.origin : site !== undefined && site !== "same-origin" && site !== "none";
    // A cookie without either header cannot be attributed to this site, so refuse it.
    const unattributed = origin === undefined && site === undefined && request.headers.cookie !== undefined;
    if (foreign || unattributed) throw new HttpError(403, "cross_site_request", "This request did not come from this site");
  }

  function clientAddress(request: IncomingMessage): string {
    if (config.trustProxy) {
      // The last entry was added by the trusted proxy; earlier ones are client-supplied.
      const forwarded = String(request.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim();
      if (forwarded !== "") return forwarded;
    }
    return request.socket.remoteAddress ?? "unknown";
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    securityHeaders(response, config.baseUrl.protocol === "https:");
    let wantsJson = request.url?.startsWith("/v1/") === true;
    let view: View = { t: TRANSLATE.en, account: undefined, signInAvailable: auth.available, submissions: config.submissions, path: "/", baseUrl: config.baseUrl, categories: registry.categories };
    try {
      let url: URL;
      let segments: string[];
      try {
        url = new URL(request.url ?? "/", config.baseUrl);
        segments = url.pathname.split("/").slice(1).map(decodeURIComponent).filter((part, index, all) => part !== "" || index < all.length - 1);
      } catch {
        throw new HttpError(400, "invalid_url", "The address is not valid");
      }
      const [prefix] = segments;
      if (isLocale(prefix) && prefix !== "en") {
        segments.shift();
        view = { ...view, t: TRANSLATE[prefix], categories: catalogIn(prefix).categories };
        url.pathname = `/${url.pathname.split("/").slice(2).join("/")}`;
        // Only pages have languages. The API, files, and forms have one address.
        if (request.method === "POST" || ["assets", "auth", "v1", "healthz", "registry.json", "robots.txt", "sitemap.xml"].includes(segments[0] ?? "")) throw notFound();
      }
      wantsJson = segments[0] === "v1";
      if (!["GET", "HEAD", "POST"].includes(request.method ?? "")) throw new HttpError(405, "method_not_allowed", "Method not allowed");
      if (url.origin !== config.baseUrl.origin) throw new HttpError(400, "invalid_url", "The address is not valid");

      const asset = segments[0] === "assets" ? assets.get(segments.slice(1).join("/")) : undefined;
      if (segments[0] === "assets") {
        if (asset === undefined) throw notFound();
        response.setHeader("etag", asset.etag);
        response.setHeader("cache-control", asset.immutable ? "public, max-age=31536000, immutable" : "no-cache");
        if (request.headers["if-none-match"] === asset.etag) return void response.writeHead(304).end();
        return void response.writeHead(200, { "content-type": asset.type }).end(asset.body);
      }
      if (url.pathname === "/healthz") return sendJson(response, registry.problems.length === 0 ? 200 : 503, { status: registry.problems.length === 0 ? "ok" : "degraded", releases: registry.reader.index.releases.length, problems: registry.problems.length });

      if (!config.submissions) {
        const [first, second] = segments;
        const allowed = first === "auth" || (first === "v1" && second === "resources" && segments.at(-1) === "votes");
        if (request.method === "POST" && !allowed) throw new HttpError(403, "read_only", `Resources are published through pull requests at ${REPOSITORY_URL}`);
        if (["submissions", "report", "moderation"].includes(first ?? "") || (["sign-in", "auth"].includes(first ?? "") && !auth.available)) throw notFound();
      }
      if (request.method === "POST") assertSameOrigin(request);
      const account = auth.account(request);
      const github = await repository.snapshot();
      if (!config.submissions && !config.previewVotes) registry.setVotes(countsOf(github.threads));
      view = { ...view, account: config.submissions ? account : undefined, path: url.pathname, categories: catalogIn(view.t.locale).categories, ...(github.stars !== undefined ? { stars: github.stars } : {}) };
      const context: Context = { request, response, url, segments, client: hasher.hash(clientAddress(request)), account, view, github };
      // Without a database only these routes depend on the visitor. Shared caches may keep the rest.
      const personal = request.method === "POST" || ["auth", "sign-in"].includes(segments[0] ?? "") || (wantsJson && segments[1] === "session");
      if (!config.submissions && !personal) response.setHeader("cdn-cache-control", "max-age=300, stale-while-revalidate=86400");
      response.setHeader("cache-control", personal || (config.submissions && account !== undefined) ? "private, no-store" : "no-cache");
      if (url.pathname === "/robots.txt") return void response.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end(`User-agent: *\nDisallow: /auth/\nDisallow: /v1/\n\nSitemap: ${config.baseUrl.origin}/sitemap.xml\n`);
      if (url.pathname === "/sitemap.xml") {
        const paths = ["/", ...registry.categories.map((category) => searchUrl({ category: category.id })), ...registry.listings.map((entry) => resourceUrl(entry.ref)), ...docs.slugs.map(docsUrl)];
        const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${(Object.keys(LOCALES) as Locale[]).flatMap((locale) => paths.map((path) => `<url><loc>${escapeHtml(new URL(localPath(path, locale), config.baseUrl).href)}</loc></url>`)).join("\n")}\n</urlset>\n`;
        return void response.writeHead(200, { "content-type": "application/xml; charset=utf-8" }).end(body);
      }
      if (url.pathname === "/registry.json" && request.method !== "POST") {
        limit(context, "read");
        const body = JSON.stringify(await registry.document());
        if (!/\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""))) return void response.writeHead(200, { "content-type": "application/json; charset=utf-8" }).end(body);
        return void response.writeHead(200, { "content-type": "application/json; charset=utf-8", "content-encoding": "gzip", vary: "accept-encoding" }).end(gzipSync(body));
      }
      await (wantsJson ? api(context) : pages(context));
    } catch (error) {
      const known = error instanceof HttpError ? error : undefined;
      // Details of unexpected errors go to the log, never to the client.
      if (known === undefined) log(`${request.method} ${new URL(request.url ?? "/", "http://x").pathname}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
      if (response.headersSent) return void response.destroy();
      const { status, code, message, details } = known ?? new HttpError(500, "internal_error", "The server could not complete the request");
      // Unread request data would otherwise be parsed as the next request.
      if (request.method === "POST" && !request.complete) response.setHeader("connection", "close");
      if (wantsJson) sendJson(response, status, { error: { code, message, ...(details.length > 0 ? { details } : {}) } });
      else sendHtml(response, status, page(view, view.t(status === 404 ? "Not found" : "Error"), errorPage(status, message, details, view.t), { here: "/" }));
    }
  }

  const server = createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, (request, response) => void handle(request, response));
  return {
    server,
    registry,
    submissions,
    db,
    handle,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          db.close();
          if (config.submissions) resolve();
          else void rm(config.dataDir, { recursive: true, force: true }).then(() => resolve());
        });
        server.closeAllConnections();
      }),
  };
}

export interface Asset {
  readonly body: Buffer;
  readonly type: string;
  readonly etag: string;
  readonly immutable: boolean;
}

const TYPES: Readonly<Record<string, string>> = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

/** A fixed set read at startup, so request paths never reach the filesystem. */
export async function loadAssets(): Promise<ReadonlyMap<string, Asset>> {
  const assets = new Map<string, Asset>();
  const add = async (name: string, path: string, immutable: boolean) => {
    const body = await readFile(path);
    assets.set(name, { body, type: TYPES[extname(name)]!, etag: `"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"`, immutable });
  };
  const dir = fileURLToPath(new URL("../public", import.meta.url));
  for (const name of await readdir(dir)) if (TYPES[extname(name)] !== undefined) await add(name, join(dir, name), false);
  const require = createRequire(import.meta.url);
  for (const font of ["geist", "geist-mono"]) {
    const root = dirname(require.resolve(`@fontsource-variable/${font}/package.json`));
    for (const subset of ["latin", "latin-ext"]) await add(`${font}-${subset}.woff2`, join(root, `files/${font}-${subset}-wght-normal.woff2`), true);
  }
  return assets;
}
