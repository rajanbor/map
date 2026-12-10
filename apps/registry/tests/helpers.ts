/** A server on a random port with its own data directory and a small publisher workspace. */

import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach } from "vitest";
import { generateSigningKey } from "@missing-ai-patterns/core";
import type { App } from "../src/app.ts";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";

export const signingKey = generateSigningKey();
const open: App[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((app) => app.close()));
});

export async function writeTree(root: string, files: Readonly<Record<string, string>>): Promise<string> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

export const skill = (name: string, extra: { readonly version?: string; readonly body?: string; readonly license?: string } = {}): string =>
  `---\nname: ${name}\ndescription: The ${name} skill. Use in tests.\nlicense: ${extra.license ?? "MIT"}\nmetadata:\n  version: "${extra.version ?? "1.0.0"}"\n  category: engineering/testing\n  updated: "2026-01-01"\n---\n${extra.body ?? "Read the change first."}\n`;

export const content = (files: Readonly<Record<string, string>> = {}): Promise<string> =>
  mkdtemp(join(tmpdir(), "map-content-")).then((root) =>
    writeTree(root, {
      ".map/map.config.json": JSON.stringify({ project: "registry", registry: { role: "publisher" } }),
      ".map/taxonomy.yaml": "version: 1\ncategories:\n  - id: ai\n    name: AI\n  - id: engineering\n    name: Engineering\n  - id: engineering/testing\n    name: Testing\n    aliases: [qa]\n",
      ".map/skills/code-review/SKILL.md": skill("code-review"),
      "docs/nav.json": JSON.stringify({ sections: [{ title: "Docs", pages: [{ slug: "", title: "Introduction", file: "docs/README.md" }] }] }),
      "docs/README.md": "# Introduction\n\nHello.\n",
      ...files,
    }),
  );

/** Response bodies are checked by the assertions, not by the compiler. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;

export interface Session {
  readonly get: (path: string, headers?: Record<string, string>) => Promise<{ status: number; text: string; headers: Headers; json: () => Json }>;
  readonly post: (path: string, body: unknown, headers?: Record<string, string>) => Promise<{ status: number; text: string; headers: Headers; json: () => Json }>;
  readonly form: (path: string, fields: Record<string, string>, headers?: Record<string, string>) => Promise<{ status: number; text: string; headers: Headers }>;
  cookie: string;
}

export interface TestServer {
  readonly app: App;
  readonly base: string;
  readonly dataDir: string;
  readonly contentRoot: string;
  /** Lines written to the server log: unexpected errors only. */
  readonly errors: string[];
  session(login?: "dev-moderator" | "dev-user"): Promise<Session>;
  submit(files: Record<string, string>, id: string, extra?: Record<string, unknown>, session?: Session): Promise<{ status: number; json: () => Json }>;
  /** Submit and publish, returning the submission id. */
  publish(id: string, text: string, session?: Session): Promise<string>;
}

/** Tests never reach the network: an empty repository with two stars. */
const noGitHub = (async (url: string | URL) => Response.json(String(url).includes("/issues?") ? [] : { stargazers_count: 2 })) as typeof globalThis.fetch;

export async function start(options: { readonly contentRoot?: string; readonly dataDir?: string; readonly env?: Record<string, string>; readonly fetch?: typeof globalThis.fetch } = {}): Promise<TestServer> {
  const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), "map-data-")));
  const contentRoot = options.contentRoot ?? (await content());
  const keyFile = join(dataDir, "key");
  await writeFile(keyFile, signingKey.privateKeyPem);
  // The origin has to be known before listening, so ask the system for a free port first.
  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port: free } = probe.address() as AddressInfo;
      probe.close(() => resolve(free));
    });
  });
  const base = `http://localhost:${port}`;
  const errors: string[] = [];
  const config = loadConfig({ HOST: "127.0.0.1", PORT: String(port), MAP_BASE_URL: base, MAP_DATA_DIR: dataDir, MAP_CONTENT_ROOT: contentRoot, MAP_SUBMISSIONS: "1", MAP_DEV_LOGIN: "1", MAP_MODERATORS: "1", MAP_SIGNING_KEY_FILE: keyFile, ...options.env });
  const app = await createApp(config, { log: (line) => errors.push(line), fetch: options.fetch ?? noGitHub });
  open.push(app);
  await new Promise<void>((resolve, reject) => app.server.once("error", reject).listen(port, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

  const call = async (session: { cookie: string }, method: string, path: string, body: string | undefined, headers: Record<string, string>) => {
    const response = await fetch(address + path, { method, redirect: "manual", headers: { ...(session.cookie !== "" ? { cookie: session.cookie } : {}), ...(method === "POST" ? { origin: base } : {}), ...headers }, ...(body !== undefined ? { body } : {}) });
    const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]!).find((value) => value.startsWith("map_session="));
    if (cookie !== undefined) session.cookie = cookie;
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, json: () => JSON.parse(text) };
  };
  const session = async (login?: string): Promise<Session> => {
    const current: Session = {
      cookie: "",
      get: (path, headers = {}) => call(current, "GET", path, undefined, headers),
      post: (path, body, headers = {}) => call(current, "POST", path, JSON.stringify(body), { "content-type": "application/json", ...headers }),
      form: (path, fields, headers = {}) => call(current, "POST", path, new URLSearchParams(fields).toString(), { "content-type": "application/x-www-form-urlencoded", ...headers }),
    };
    if (login !== undefined) await current.form("/auth/dev", { login, return: "/" });
    return current;
  };
  const submit: TestServer["submit"] = async (files, id, extra = {}, from) =>
    (from ?? (await session())).post("/v1/submissions", { type: "skill", id, files: Object.entries(files).map(([path, text]) => ({ path, encoding: "utf8", content: text })), rightsConfirmed: true, ...extra });
  return {
    app, base, dataDir, contentRoot, errors, session, submit,
    async publish(id, text, from) {
      const created = await submit({ "SKILL.md": text }, id, {}, from);
      if (created.status !== 201) throw new Error(JSON.stringify(created.json()));
      const submissionId = created.json().data.id as string;
      const result = await (await session("dev-moderator")).form(`/moderation/submissions/${submissionId}`, { decision: "publish", note: "" });
      if (result.status !== 303) throw new Error(result.text);
      return submissionId;
    },
  };
}
