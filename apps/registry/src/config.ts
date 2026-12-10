/** Server configuration from the environment. Invalid or unsafe settings stop startup. */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isKeyId, keyIdOf } from "@missing-ai-patterns/core";

export interface Config {
  readonly baseUrl: URL;
  readonly host: string;
  readonly port: number;
  readonly production: boolean;
  readonly dataDir: string;
  /** Repository root that holds `.map/`, `docs/`, and `library/`. */
  readonly contentRoot: string;
  /**
   * Accept submissions, votes, and moderation in this server's own database. When false,
   * resources are published through pull requests and votes are kept on GitHub (ADR-0014).
   */
  readonly submissions: boolean;
  readonly devLogin: boolean;
  /**
   * Keep votes on this computer, so that the hearts can be tried while developing without a
   * GitHub App. Only on a local address, and these votes never reach GitHub.
   */
  readonly previewVotes: boolean;
  readonly github?: { readonly clientId: string; readonly clientSecret: string };
  readonly githubToken?: string;
  readonly moderators: ReadonlySet<number>;
  readonly signing?: { readonly privateKeyPem: string; readonly keyId: string };
  readonly trustedKeys: readonly string[];
  readonly trustProxy: boolean;
}

type Env = Readonly<Record<string, string | undefined>>;

const REPOSITORY_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export function loadConfig(env: Env): Config {
  const value = (name: string) => (env[name] === undefined || env[name] === "" ? undefined : env[name]);
  const host = value("HOST") ?? "127.0.0.1";
  const port = Number(value("PORT") ?? 4321);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT must be a port number");
  const production = value("NODE_ENV") === "production";
  const baseUrl = new URL(value("MAP_BASE_URL") ?? `http://localhost:${port}`);
  if (baseUrl.pathname !== "/" || baseUrl.search !== "") throw new Error("MAP_BASE_URL must be an origin without a path");
  if (production && baseUrl.protocol !== "https:") throw new Error("MAP_BASE_URL must use https in production");

  const submissions = value("MAP_SUBMISSIONS") === "1";

  // Without submissions there is nothing to moderate or sign, so those settings are not used.
  const devLogin = submissions && value("MAP_DEV_LOGIN") === "1";
  if (devLogin && production) throw new Error("MAP_DEV_LOGIN cannot be used in production");
  if (devLogin && !(LOOPBACK.has(host) && LOOPBACK.has(baseUrl.hostname))) throw new Error("MAP_DEV_LOGIN requires HOST and MAP_BASE_URL to be loopback addresses");

  const clientId = value("GITHUB_CLIENT_ID");
  const clientSecret = value("GITHUB_CLIENT_SECRET");
  if ((clientId === undefined) !== (clientSecret === undefined)) throw new Error("set both GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, or neither");

  const previewVotes = !submissions && value("MAP_DEV_LOGIN") === "1" && clientId === undefined && !production && LOOPBACK.has(host) && LOOPBACK.has(baseUrl.hostname);

  const moderators = new Set(submissions ? list(value("MAP_MODERATORS")).map(Number) : []);
  if ([...moderators].some((id) => !Number.isSafeInteger(id) || id < 1)) throw new Error("MAP_MODERATORS must be numeric GitHub account ids");

  const keyFile = submissions ? value("MAP_SIGNING_KEY_FILE") : undefined;
  const privateKeyPem = keyFile !== undefined ? readFileSync(resolve(keyFile), "utf8") : undefined;
  const signing = privateKeyPem !== undefined ? { privateKeyPem, keyId: keyIdOf(privateKeyPem) } : undefined;
  const trustedKeys = list(value("MAP_TRUSTED_KEYS"));
  if (!trustedKeys.every(isKeyId)) throw new Error("MAP_TRUSTED_KEYS must contain keys such as ed25519:<43 characters>");

  const githubToken = value("GITHUB_TOKEN");
  return {
    baseUrl,
    host,
    port,
    production,
    dataDir: resolve(value("MAP_DATA_DIR") ?? "data"),
    contentRoot: resolve(value("MAP_CONTENT_ROOT") ?? REPOSITORY_ROOT),
    submissions,
    devLogin,
    previewVotes,
    ...(clientId !== undefined && clientSecret !== undefined ? { github: { clientId, clientSecret } } : {}),
    ...(githubToken !== undefined ? { githubToken } : {}),
    moderators,
    ...(signing !== undefined ? { signing } : {}),
    trustedKeys: [...(signing !== undefined ? [signing.keyId] : []), ...trustedKeys],
    trustProxy: value("MAP_TRUST_PROXY") === "1",
  };
}

const list = (text: string | undefined): string[] => (text ?? "").split(",").map((item) => item.trim()).filter((item) => item !== "");
