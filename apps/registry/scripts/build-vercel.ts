/**
 * Builds the read-only site for Vercel: one function with the content of this repository,
 * and static assets. The format is the Vercel Build Output API, version 3.
 *
 * Usage: node scripts/build-vercel.ts [output directory]
 */

import { cp, lstat, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { readCurated } from "@missing-ai-patterns/core";
import { loadAssets } from "../src/app.ts";

const APP = fileURLToPath(new URL("..", import.meta.url));
const ROOT = resolve(APP, "../..");
const output = resolve(process.argv[2] ?? join(ROOT, ".vercel/output"));
const server = join(output, "functions/server.func");

async function write(path: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

// Invalid content stops the deployment, so the previous one stays live.
const { releases, linked } = await readCurated(join(ROOT, ".map"));

await rm(output, { recursive: true, force: true });
await build({
  entryPoints: [join(APP, "src/vercel.ts")],
  outfile: join(server, "index.mjs"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  // Bundled CommonJS code calls require() for Node's own modules.
  banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
  logLevel: "warning",
});
await write(join(server, ".vc-config.json"), json({ runtime: "nodejs24.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false }));

const nav = JSON.parse(await readFile(join(ROOT, "docs/nav.json"), "utf8")) as { sections: { pages: { file: string }[] }[] };
const files = ["docs/nav.json", "library/ROADMAP.md", ...nav.sections.flatMap((section) => section.pages.map((page) => page.file))];
await cp(join(ROOT, "docs/pl"), join(server, "content/docs/pl"), { recursive: true });
for (const file of files) await write(join(server, "content", file), await readFile(join(ROOT, file)));
const generated = new Set([".map/cache", ".map/reports"]);
await cp(join(ROOT, ".map"), join(server, "content/.map"), { recursive: true, filter: (source) => !generated.has(relative(ROOT, source)) });
const contentMap = join(server, "content/.map");
const executables: string[] = [];
for (const path of (await readdir(contentMap, { recursive: true })).sort()) {
  const stat = await lstat(join(contentMap, path));
  if (stat.isFile() && (stat.mode & 0o111) !== 0) executables.push(path);
}
await write(join(server, "content/executables.json"), json(executables));

for (const [name, asset] of await loadAssets()) await write(join(output, "static/assets", name), asset.body);
await write(join(output, "config.json"), json({
  version: 3,
  routes: [
    { src: "/assets/.*", headers: { "x-content-type-options": "nosniff" }, continue: true },
    { src: "/assets/.*\\.woff2", headers: { "cache-control": "public, max-age=31536000, immutable" }, continue: true },
    { handle: "filesystem" },
    { src: "/.*", dest: "/server" },
  ],
}));
console.log(`Vercel output in ${relative(process.cwd(), output) || "."}: ${releases.length} resources, ${new Set(linked.map((entry) => entry.ref)).size} linked skills`);
