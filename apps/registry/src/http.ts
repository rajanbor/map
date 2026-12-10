/** Request and response helpers shared by every route. */

import type { IncomingMessage, ServerResponse } from "node:http";

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: readonly string[];

  constructor(status: number, code: string, message: string, details: readonly string[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (message = "Not found"): HttpError => new HttpError(404, "not_found", message);

const MAX_BODY = 1024 * 1024;

export async function readBody(request: IncomingMessage): Promise<string> {
  const tooLarge = () => new HttpError(413, "too_large", `The request body must be at most ${MAX_BODY / 1024} KB`);
  if (Number(request.headers["content-length"] ?? 0) > MAX_BODY) throw tooLarge();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const mediaType = (request: IncomingMessage) => (request.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();

export async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  // Requiring this type also stops plain HTML forms on other sites from calling the API.
  if (mediaType(request) !== "application/json") throw new HttpError(415, "unsupported_media_type", "Send application/json");
  let data: unknown;
  try {
    data = JSON.parse(await readBody(request));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "invalid_json", "The request body is not valid JSON");
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new HttpError(400, "invalid_json", "The request body must be a JSON object");
  return data as Record<string, unknown>;
}

export async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  if (mediaType(request) !== "application/x-www-form-urlencoded") throw new HttpError(415, "unsupported_media_type", "Send a form");
  return new URLSearchParams(await readBody(request));
}

export function cookies(request: IncomingMessage): Map<string, string> {
  return new Map((request.headers.cookie ?? "").split(";").flatMap((part) => {
    const at = part.indexOf("=");
    return at === -1 ? [] : [[part.slice(0, at).trim(), part.slice(at + 1).trim()] as const];
  }));
}

export function setCookie(response: ServerResponse, name: string, value: string, options: { readonly secure: boolean; readonly maxAge: number; readonly readable?: boolean }): void {
  const parts = [`${name}=${value}`, "Path=/", ...(options.readable === true ? [] : ["HttpOnly"]), "SameSite=Lax", `Max-Age=${options.maxAge}`, ...(options.secure ? ["Secure"] : [])];
  response.appendHeader("set-cookie", parts.join("; "));
}

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "form-action 'self' https://github.com",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

export function securityHeaders(response: ServerResponse, secure: boolean): void {
  response.setHeader("content-security-policy", CSP);
  response.setHeader("x-content-type-options", "nosniff");
  // "no-referrer" would make browsers send `Origin: null` with same-site forms.
  response.setHeader("referrer-policy", "same-origin");
  response.setHeader("cross-origin-opener-policy", "same-origin");
  response.setHeader("permissions-policy", "camera=(), geolocation=(), microphone=()");
  if (secure) response.setHeader("strict-transport-security", "max-age=31536000; includeSubDomains");
}

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
}

export function sendHtml(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { "content-type": "text/html; charset=utf-8" }).end(body);
}

export function redirect(response: ServerResponse, location: string, status = 303): void {
  response.writeHead(status, { location }).end();
}

/** A path on this site to return to. Anything else becomes "/". */
export function safeReturnPath(value: string | null | undefined): string {
  return value !== null && value !== undefined && /^\/(?![/\\])[^\s\\]*$/.test(value) ? value : "/";
}
