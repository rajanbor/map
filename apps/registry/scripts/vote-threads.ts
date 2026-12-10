/**
 * Creates the missing vote threads: one closed issue per resource, with the label `votes`.
 * Running it again changes nothing. The issues are closed to keep the issue list readable,
 * and must not be locked, because GitHub then refuses reactions.
 *
 * Usage: GITHUB_TOKEN=... node apps/registry/scripts/vote-threads.ts [--dry-run]
 */

import { fileURLToPath } from "node:url";
import { readCurated } from "../../../packages/core/src/index.ts";
import { REPOSITORY, VOTE_LABEL, githubRequest, listThreads, voteTitle } from "../src/repository.ts";

const token = process.env["GITHUB_TOKEN"];
const dryRun = process.argv.includes("--dry-run");
if (!dryRun && (token === undefined || token === "")) throw new Error("GITHUB_TOKEN is required");

const { releases, linked } = await readCurated(fileURLToPath(new URL("../../../.map", import.meta.url)));
const existing = await listThreads(fetch, token);
const all = new Map([...releases, ...linked].map((release) => [release.ref, release]));
const missing = [...all.values()].filter((release) => !existing.has(release.ref));
const issues = `https://api.github.com/repos/${REPOSITORY}/issues`;

async function send(url: string, method: string, body: unknown): Promise<{ number: number }> {
  const response = await githubRequest(fetch, url, token, { method, body });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}: ${await response.text()}`);
  return (await response.json()) as { number: number };
}

for (const { ref, manifest } of missing) {
  if (!dryRun) {
    const body = `React to this post with 👍 to vote for **${manifest.name}** (\`${ref}\`) in the MAP registry. Remove the reaction to take the vote back.\n\nThis issue only counts votes. Please open a new issue to report a problem.`;
    const { number } = await send(issues, "POST", { title: voteTitle(ref), body, labels: [VOTE_LABEL] });
    await send(`${issues}/${number}`, "PATCH", { state: "closed", state_reason: "completed" });
  }
  console.log(`${dryRun ? "would create" : "created"}: ${voteTitle(ref)}`);
}
console.log(`${existing.size} existing, ${missing.length} missing.`);
