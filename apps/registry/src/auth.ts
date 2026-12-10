/**
 * Sign-in with GitHub. There are two kinds of session:
 *
 * - With submissions, the server keeps the numeric id and login in its database, discards
 *   the access token, and stores session tokens as hashes.
 * - Without them there is no database. The access token is needed to vote as the user, so
 *   it is kept in an encrypted cookie that only this server can read.
 */

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Config } from "./config.ts";
import type { Database, Row } from "./db.ts";
import { HttpError, cookies, setCookie } from "./http.ts";

export interface Account {
  readonly id: number;
  readonly githubId: number;
  readonly login: string;
  readonly moderator: boolean;
  /** Present only in sessions without a database. Acts as the user, so never send it to a page. */
  readonly githubToken?: string;
}

const SESSION_COOKIE = "map_session";
const STATE_COOKIE = "map_oauth";
/** Tells page scripts that asking for the session is worthwhile. Grants nothing. */
const HINT_COOKIE = "map_signed_in";
const SESSION_SECONDS = 30 * 24 * 60 * 60;

export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");
export const newToken = (): string => randomBytes(32).toString("base64url");

/** Local accounts for development. Their ids are too low to belong to real contributors. */
export const DEV_ACCOUNTS = [{ githubId: 1, login: "dev-moderator" }, { githubId: 2, login: "dev-user" }] as const;

export class Auth {
  private readonly config: Config;
  private readonly db: Database;
  private readonly fetch: typeof globalThis.fetch;

  constructor(config: Config, db: Database, fetch: typeof globalThis.fetch) {
    this.config = config;
    this.db = db;
    this.fetch = fetch;
  }

  private get secure(): boolean {
    return this.config.baseUrl.protocol === "https:";
  }

  get available(): boolean {
    return this.config.github !== undefined || this.config.devLogin;
  }

  account(request: IncomingMessage): Account | undefined {
    const token = cookies(request).get(SESSION_COOKIE);
    if (token === undefined) return undefined;
    if (!this.config.submissions) return this.unseal(token);
    const row = this.db.get("SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account_id WHERE token_hash = ? AND expires_at > ?", hashToken(token), new Date().toISOString());
    return row === undefined ? undefined : this.toAccount(row);
  }

  private toAccount(row: Row): Account {
    const githubId = Number(row["github_id"]);
    return { id: Number(row["id"]), githubId, login: String(row["login"]), moderator: this.config.moderators.has(githubId) };
  }

  signIn(response: ServerResponse, githubId: number, login: string): Account {
    const now = new Date();
    this.db.run("DELETE FROM sessions WHERE expires_at <= ?", now.toISOString());
    this.db.run("INSERT INTO accounts (github_id, login, created_at) VALUES (?, ?, ?) ON CONFLICT (github_id) DO UPDATE SET login = excluded.login", githubId, login, now.toISOString());
    const account = this.toAccount(this.db.get("SELECT * FROM accounts WHERE github_id = ?", githubId)!);
    const token = newToken();
    this.db.run("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)", hashToken(token), account.id, new Date(now.getTime() + SESSION_SECONDS * 1000).toISOString());
    setCookie(response, SESSION_COOKIE, token, { secure: this.secure, maxAge: SESSION_SECONDS });
    return account;
  }

  private get key(): Buffer {
    return Buffer.from(hkdfSync("sha256", this.config.github!.clientSecret, "", "map-session-v1", 32));
  }

  private seal(response: ServerResponse, githubId: number, login: string, githubToken: string, seconds: number): void {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const text = JSON.stringify({ githubId, login, githubToken, expiresAt: Date.now() + seconds * 1000 });
    const sealed = Buffer.concat([iv, cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
    setCookie(response, SESSION_COOKIE, sealed.toString("base64url"), { secure: this.secure, maxAge: seconds });
    setCookie(response, HINT_COOKIE, "1", { secure: this.secure, maxAge: seconds, readable: true });
  }

  private unseal(value: string): Account | undefined {
    if (this.config.github === undefined) return undefined;
    try {
      const sealed = Buffer.from(value, "base64url");
      const decipher = createDecipheriv("aes-256-gcm", this.key, sealed.subarray(0, 12), { authTagLength: 16 });
      decipher.setAuthTag(sealed.subarray(-16));
      const text = Buffer.concat([decipher.update(sealed.subarray(12, -16)), decipher.final()]).toString("utf8");
      const { githubId, login, githubToken, expiresAt } = JSON.parse(text) as { githubId: number; login: string; githubToken: string; expiresAt: number };
      return expiresAt > Date.now() ? { id: githubId, githubId, login, moderator: false, githubToken } : undefined;
    } catch {
      return undefined; // Altered, or sealed with an earlier client secret.
    }
  }

  async signOut(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const token = cookies(request).get(SESSION_COOKIE);
    if (!this.config.submissions) {
      const { github } = this.config;
      const githubToken = this.account(request)?.githubToken;
      this.clear(response);
      // Best effort: the token also expires by itself.
      if (github !== undefined && githubToken !== undefined) {
        await this.fetch(`https://api.github.com/applications/${github.clientId}/token`, {
          method: "DELETE",
          headers: { accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "map-registry", authorization: `Basic ${Buffer.from(`${github.clientId}:${github.clientSecret}`).toString("base64")}` },
          body: JSON.stringify({ access_token: githubToken }),
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        }).catch(() => undefined);
      }
      return;
    }
    if (token !== undefined) this.db.run("DELETE FROM sessions WHERE token_hash = ?", hashToken(token));
    this.clear(response);
  }

  /** Forget the session in this browser. */
  clear(response: ServerResponse): void {
    for (const name of [SESSION_COOKIE, HINT_COOKIE]) setCookie(response, name, "", { secure: this.secure, maxAge: 0 });
  }

  /** GitHub's authorization page. No scopes are requested. A GitHub App has its own fixed permissions. */
  startGitHub(response: ServerResponse, returnTo: string): string {
    if (this.config.github === undefined) throw new HttpError(503, "sign_in_unavailable", "GitHub sign-in is not configured on this server");
    const state = newToken();
    const verifier = newToken();
    setCookie(response, STATE_COOKIE, `${state}.${Buffer.from(returnTo).toString("base64url")}.${verifier}`, { secure: this.secure, maxAge: 600 });
    const url = new URL("https://github.com/login/oauth/authorize");
    url.search = new URLSearchParams({ client_id: this.config.github.clientId, redirect_uri: this.callbackUrl, state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }).toString();
    return url.href;
  }

  private get callbackUrl(): string {
    return new URL("/auth/github/callback", this.config.baseUrl).href;
  }

  async finishGitHub(request: IncomingMessage, response: ServerResponse, query: URLSearchParams): Promise<string> {
    const { github } = this.config;
    const [expected = "", returnTo = "", verifier = ""] = (cookies(request).get(STATE_COOKIE) ?? "").split(".");
    setCookie(response, STATE_COOKIE, "", { secure: this.secure, maxAge: 0 });
    const state = query.get("state") ?? "";
    const code = query.get("code") ?? "";
    if (github === undefined || expected === "" || code === "" || !timingSafeEqual(Buffer.from(hashToken(expected)), Buffer.from(hashToken(state)))) {
      throw new HttpError(400, "sign_in_failed", "Sign-in failed or expired. Start again.");
    }
    const failed = () => new HttpError(502, "sign_in_failed", "GitHub did not complete the sign-in. Try again.");
    const request_ = { signal: AbortSignal.timeout(10_000), redirect: "error" as const };
    const tokenResponse = await this.fetch("https://github.com/login/oauth/access_token", {
      ...request_,
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: github.clientId, client_secret: github.clientSecret, code, redirect_uri: this.callbackUrl, code_verifier: verifier }),
    }).catch(() => undefined);
    const { access_token: token, expires_in: expiresIn } = ((await tokenResponse?.json().catch(() => undefined)) ?? {}) as { access_token?: unknown; expires_in?: unknown };
    if (typeof token !== "string") throw failed();
    const userResponse = await this.fetch("https://api.github.com/user", { ...request_, headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "user-agent": "map-registry" } }).catch(() => undefined);
    const user = userResponse?.ok === true ? ((await userResponse.json().catch(() => undefined)) as { id?: unknown; login?: unknown } | undefined) : undefined;
    if (!Number.isSafeInteger(user?.id) || typeof user?.login !== "string" || !GITHUB_LOGIN.test(user.login)) throw failed();
    if (this.config.submissions) this.signIn(response, user.id as number, user.login);
    else this.seal(response, user.id as number, user.login, token, Math.min(typeof expiresIn === "number" && expiresIn > 0 ? expiresIn : 28_800, 28_800));
    return Buffer.from(returnTo, "base64url").toString("utf8");
  }
}

export const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
