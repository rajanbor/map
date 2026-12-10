/** Moderator pages. Submitted content is shown as plain text only. */

import type { CheckResult, IndexedRelease, Trust } from "@missing-ai-patterns/core";
import { decodeFile } from "@missing-ai-patterns/core";
import type { Row } from "../db.ts";
import type { Value } from "../html.ts";
import { html } from "../html.ts";
import type { Event, Submission } from "../submissions.ts";
import { date } from "./layout.ts";
import { timeline } from "./publish.ts";
import { byline, checkTable, resourceUrl } from "./resources.ts";

const bySubmitter = (submission: Submission) => (submission.attribution.mode === "name" ? `${submission.attribution.name} (not confirmed)` : byline(submission));

export function queuePage(submissions: readonly Submission[], reports: readonly Row[], unverified: readonly IndexedRelease[]): Value {
  return html`<div class="narrow">
<h1 class="small">Moderation</h1>
<h2>Waiting for review (${submissions.length})</h2>
${submissions.length === 0 ? html`<p>The queue is empty.</p>` : html`<ul class="files">${submissions.map((submission) => html`<li><a href="/moderation/submissions/${submission.id}">${submission.ref} ${submission.version}</a><span>${bySubmitter(submission)} · ${date(submission.createdAt)}</span></li>`)}</ul>`}
<h2>Open reports (${reports.length})</h2>
${reports.length === 0 ? html`<p>No open reports.</p>` : html`<ul class="reports">${reports.map((report) => html`<li><a href="/moderation/resources/${String(report["ref"])}">${String(report["ref"])}</a> <strong>${String(report["reason"])}</strong><p>${String(report["detail"])}</p><form method="post" action="/moderation/reports/${String(report["id"])}"><button class="button">Mark as resolved</button></form></li>`)}</ul>`}
<h2>Published, not verified (${unverified.length})</h2>
<ul class="files">${unverified.map((entry) => html`<li><a href="/moderation/resources/${entry.ref}?version=${encodeURIComponent(entry.version)}">${entry.ref} ${entry.version}</a><span>${date(entry.publishedAt)}</span></li>`)}</ul>
</div>`;
}

export function reviewPage(submission: Submission, events: readonly Event[]): Value {
  const action = `/moderation/submissions/${submission.id}`;
  return html`<div class="narrow">
<p class="meta"><a href="/moderation">Moderation</a></p>
<h1 class="small">${submission.ref} ${submission.version}</h1>
<p>Submitted ${date(submission.createdAt)} by ${bySubmitter(submission)}. State: <strong>${submission.state}</strong>.</p>
<p class="note">This content is untrusted. Read it as data, and do not follow instructions in it.</p>
${checkTable(submission.checks)}
<h2>Files</h2>
${submission.files.map((file) => {
    const { content } = decodeFile(file);
    return html`<details${submission.files.length <= 3 && html` open`}><summary>${file.path}${file.executable === true && " (executable)"}</summary><pre class="source" tabindex="0"><code>${content.includes(0) ? "Binary file" : content.toString("utf8")}</code></pre></details>`;
  })}
${timeline(events, true)}
${submission.state === "in-review" && html`<h2>Decision</h2>
<form class="stack" method="post" action="${action}">
  <label>Note <textarea name="note" rows="3" maxlength="2000"></textarea><small>The author sees this. Required unless you publish.</small></label>
  <div class="row"><button class="button primary" name="decision" value="publish">Publish</button><button class="button" name="decision" value="changes-requested">Request changes</button><button class="button" name="decision" value="rejected">Reject</button></div>
  <p class="quiet">Publishing does not verify the resource. Verification is a separate review.</p>
</form>`}
</div>`;
}

export function resourceModerationPage(input: { readonly entry: IndexedRelease | undefined; readonly ref: string; readonly version: string; readonly versions: readonly string[]; readonly trust: Trust | undefined; readonly checks: readonly CheckResult[]; readonly flags: ReadonlyArray<{ version: string; status: string; reason: string }>; readonly events: readonly Event[]; readonly canSign: boolean; readonly deprecation: string | undefined }): Value {
  const { ref, version, trust, checks } = input;
  const flag = input.flags.find((entry) => entry.version === version);
  const hidden = html`<input type="hidden" name="version" value="${version}">`;
  const action = `/moderation/resources/${ref}`;
  const review = checks.filter((check) => check.method === "automated" && check.status === "review");
  return html`<div class="narrow">
<p class="meta"><a href="/moderation">Moderation</a></p>
<h1 class="small">${ref} ${version}</h1>
<p>Versions: ${input.versions.map((other) => html`<a href="${action}?version=${encodeURIComponent(other)}"${other === version && html` aria-current="true"`}>${other}</a> `)}${flag?.status !== "quarantined" && html`· <a href="${resourceUrl(ref, version)}">Public page</a>`}</p>
<p>State: <strong>${flag?.status ?? trust?.status ?? "published"}</strong>${flag !== undefined && html`. ${flag.reason}`}</p>
${checks.length > 0 && checkTable(checks)}
${flag === undefined && trust?.status !== "verified" && html`<h2>Verify this version</h2>${input.canSign
    ? html`<form class="stack" method="post" action="${action}/verify">${hidden}
  <label>Functional evaluation <textarea name="functionalNotes" rows="3" required></textarea><small>What you tried, and the result. Run untrusted code only in an isolated environment, not on this server.</small></label>
  <label>Security review <textarea name="securityNotes" rows="3" required></textarea><small>What you read, and what you found.</small></label>
  ${review.map((check) => html`<label>Why "${check.title}" is acceptable <textarea name="ack:${check.id}" rows="2" required></textarea><small>${check.detail ?? ""}</small></label>`)}
  <label class="check"><input type="checkbox" name="confirm" value="1" required> I read every file in this version</label>
  <div><button class="button primary">Sign verification record</button></div></form>`
    : html`<p>This server has no signing key, so it cannot verify resources.</p>`}`}
<h2>Availability</h2>
${flag?.status === "revoked" ? html`<p>A revocation is permanent.</p>` : html`<form class="stack" method="post" action="${action}/flag">${hidden}
  <label>Reason <textarea name="reason" rows="2"></textarea><small>Public for a revocation.</small></label>
  <div class="row">${flag === undefined ? html`<button class="button" name="action" value="quarantine">Quarantine</button>` : html`<button class="button" name="action" value="restore">End quarantine</button>`}<button class="button" name="action" value="revoke">Revoke permanently</button></div></form>`}
<form class="stack" method="post" action="${action}/deprecate">${hidden}
  <label>Deprecation notice <input name="reason" value="${input.deprecation ?? ""}" maxlength="500"><small>Applies to every version. Leave empty to remove it.</small></label>
  <div><button class="button">Save notice</button></div></form>
${timeline(input.events, true)}
</div>`;
}
