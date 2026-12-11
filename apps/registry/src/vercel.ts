/** Entry point of the Vercel function. `scripts/build-vercel.ts` bundles it. */

import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const { env } = process;
const production = env["VERCEL_ENV"] === "production";
const host = production ? env["VERCEL_PROJECT_PRODUCTION_URL"] : env["VERCEL_URL"];
const content = join(import.meta.dirname, "content");
// Vercel marks every file as executable, which would make documentation look like scripts.
const executables = new Set(JSON.parse(await readFile(join(content, "executables.json"), "utf8")) as string[]);
const app = await createApp(
  loadConfig({
    NODE_ENV: "production",
    // Vercel replaces this header, so clients cannot choose its value.
    MAP_TRUST_PROXY: "1",
    MAP_BASE_URL: env["MAP_BASE_URL"] || `https://${host}`,
    MAP_TRUSTED_KEYS: env["MAP_TRUSTED_KEYS"],
    GITHUB_TOKEN: env["GITHUB_TOKEN"],
    // Previews have other addresses, which the GitHub App does not accept as a callback.
    ...(production ? { GITHUB_CLIENT_ID: env["GITHUB_CLIENT_ID"], GITHUB_CLIENT_SECRET: env["GITHUB_CLIENT_SECRET"] } : {}),
    MAP_CONTENT_ROOT: content,
  }),
  // Vercel serves the assets itself.
  { assets: new Map(), executables },
);

export default function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  return app.handle(request, response);
}
