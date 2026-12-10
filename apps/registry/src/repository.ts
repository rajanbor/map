/**
 * Stars and votes, read from the GitHub repository that holds the resources (ADR-0014).
 *
 * Each resource has one issue labelled `votes`, and a vote is a 👍 reaction on it. GitHub
 * allows one per account, so no database is needed. `scripts/vote-threads.ts` creates the
 * issues when a resource is merged.
 */

import { HttpError } from "./http.ts";

export const REPOSITORY = "rajanbor/map";
export const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;
export const VOTE_LABEL = "votes";
export const voteTitle = (ref: string): string => `Votes: ${ref}`;
const VOTE_TITLE = /^Votes: ([a-z]+\/[a-z0-9][a-z0-9/-]*)$/;

const API = `https://api.github.com/repos/${REPOSITORY}`;
const FRESH_MS = 5 * 60_000;
const RETRY_MS = 60_000;
const MAX_PAGES = 20;

type Fetch = typeof globalThis.fetch;

export interface Thread {
  readonly number: number;
  readonly url: string;
  readonly votes: number;
}

export interface Snapshot {
  readonly stars?: number;
  readonly threads: ReadonlyMap<string, Thread>;
}

export function githubRequest(fetch: Fetch, url: string, token: string | undefined, init: { readonly method?: string; readonly body?: unknown; readonly timeout?: number } = {}): Promise<Response> {
  return fetch(url, {
    method: init.method ?? "GET",
    headers: { accept: "application/vnd.github+json", "user-agent": "map-registry", ...(token !== undefined ? { authorization: `Bearer ${token}` } : {}), ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(init.timeout ?? 10_000),
  });
}

/** Only maintainers can add labels, so an issue with the same title from someone else does not count. */
export async function listThreads(fetch: Fetch, token?: string, timeout?: number): Promise<Map<string, Thread>> {
  const threads = new Map<string, Thread>();
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const response = await githubRequest(fetch, `${API}/issues?labels=${VOTE_LABEL}&state=all&sort=created&direction=asc&per_page=100&page=${page}`, token, { ...(timeout !== undefined ? { timeout } : {}) });
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for the vote threads`);
    const issues = (await response.json()) as Array<{ number: number; title: string; reactions?: { "+1"?: number }; pull_request?: unknown }>;
    for (const issue of issues) {
      const ref = VOTE_TITLE.exec(issue.title)?.[1];
      if (ref === undefined || issue.pull_request !== undefined || threads.has(ref)) continue;
      threads.set(ref, { number: issue.number, url: `${REPOSITORY_URL}/issues/${issue.number}`, votes: issue.reactions?.["+1"] ?? 0 });
    }
    if (issues.length < 100) break;
  }
  return threads;
}

export class Repository {
  private readonly fetch: Fetch;
  private readonly token: string | undefined;
  private readonly log: (line: string) => void;
  private current: Snapshot = { threads: new Map() };
  private nextAt = 0;
  private pending: Promise<void> | undefined;

  constructor(options: { readonly fetch: Fetch; readonly token?: string; readonly log: (line: string) => void }) {
    this.fetch = options.fetch;
    this.token = options.token;
    this.log = options.log;
  }

  /** At most five minutes old. If GitHub does not answer, the last known values stay. */
  async snapshot(now = Date.now()): Promise<Snapshot> {
    if (now >= this.nextAt) await (this.pending ??= this.refresh(now).finally(() => (this.pending = undefined)));
    return this.current;
  }

  private async refresh(now: number): Promise<void> {
    const stars = async () => {
      const response = await githubRequest(this.fetch, API, this.token, { timeout: 3000 });
      if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for the repository`);
      return Number(((await response.json()) as { stargazers_count?: unknown }).stargazers_count);
    };
    const [count, threads] = await Promise.allSettled([stars(), listThreads(this.fetch, this.token, 3000)]);
    for (const result of [count, threads]) if (result.status === "rejected") this.log(`GitHub data was not refreshed: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    const latest = count.status === "fulfilled" && Number.isSafeInteger(count.value) ? count.value : this.current.stars;
    this.current = { ...(latest !== undefined ? { stars: latest } : {}), threads: threads.status === "fulfilled" ? threads.value : this.current.threads };
    this.nextAt = now + (count.status === "fulfilled" && threads.status === "fulfilled" ? FRESH_MS : RETRY_MS);
  }

  /** Adds or removes the 👍 of the account that owns `userToken`. Returns the new count. */
  async vote(ref: string, voted: boolean, userToken: string): Promise<number> {
    const thread = (await this.snapshot()).threads.get(ref);
    if (thread === undefined) throw new HttpError(409, "voting_unavailable", "Voting for this resource is not open yet. Try again in a few minutes.");
    const reactions = `${API}/issues/${thread.number}/reactions`;
    const call = async (url: string, method: string, body?: unknown) => {
      const response = await githubRequest(this.fetch, url, userToken, { method, body }).catch(() => undefined);
      if (response?.status === 401) throw new HttpError(401, "sign_in_required", "Sign in again to vote");
      if (response?.ok !== true) throw new HttpError(502, "vote_failed", "GitHub did not accept the vote. Try again later.");
      return response;
    };
    // Adding a reaction that exists returns it with status 200, which also gives its id.
    const added = await call(reactions, "POST", { content: "+1" });
    let change = added.status === 201 ? 1 : 0;
    if (!voted) {
      const { id } = (await added.json()) as { id: number };
      await call(`${reactions}/${Number(id)}`, "DELETE");
      change -= 1;
    }
    const votes = Math.max(0, thread.votes + change);
    this.current = { ...this.current, threads: new Map(this.current.threads).set(ref, { ...thread, votes }) };
    return votes;
  }

  /** The resources that the account voted for. */
  async votesOf(userToken: string): Promise<string[]> {
    const refs: string[] = [];
    let after: string | null = null;
    const [owner, name] = REPOSITORY.split("/");
    const query = "query($owner:String!,$name:String!,$label:String!,$after:String){repository(owner:$owner,name:$name){issues(labels:[$label],first:100,after:$after){pageInfo{hasNextPage endCursor}nodes{title reactionGroups{content viewerHasReacted}}}}}";
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const response: Response | undefined = await githubRequest(this.fetch, "https://api.github.com/graphql", userToken, { method: "POST", body: { query, variables: { owner, name, label: VOTE_LABEL, after } } }).catch(() => undefined);
      if (response?.status === 401) throw new HttpError(401, "sign_in_required", "Sign in again");
      const body = (response?.ok === true ? await response.json() : undefined) as { data?: { repository?: { issues: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Array<{ title: string; reactionGroups: Array<{ content: string; viewerHasReacted: boolean }> | null }> } } } } | undefined;
      const issues = body?.data?.repository?.issues;
      if (issues === undefined) throw new HttpError(502, "github_unavailable", "GitHub could not be reached. Try again later.");
      for (const node of issues.nodes) {
        const ref = VOTE_TITLE.exec(node.title)?.[1];
        if (ref !== undefined && node.reactionGroups?.some((group) => group.content === "THUMBS_UP" && group.viewerHasReacted) === true) refs.push(ref);
      }
      if (!issues.pageInfo.hasNextPage) break;
      after = issues.pageInfo.endCursor;
    }
    return refs;
  }
}
