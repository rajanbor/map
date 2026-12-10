/** Publishing, submission status, reporting, sign-in, and error pages. */

import type { Taxonomy } from "@missing-ai-patterns/core";
import { RESOURCE_TYPES, activeCategories } from "@missing-ai-patterns/core";
import type { Value } from "../html.ts";
import { html, icon } from "../html.ts";
import type { Translate } from "../i18n.ts";
import type { Event, Submission } from "../submissions.ts";
import type { View } from "./layout.ts";
import { date } from "./layout.ts";
import { checkTable, copyable, resourceUrl } from "./resources.ts";

const STATE_LABEL: Readonly<Record<Submission["state"], string>> = {
  "in-review": "Waiting for review",
  "changes-requested": "Changes requested",
  rejected: "Rejected",
  approved: "Approved",
  published: "Published",
};
export const stateLabel = (state: Submission["state"]): string => STATE_LABEL[state];

const signInLink = (view: View) => `/sign-in?return=${encodeURIComponent(view.path)}`;

export function publishPage(view: View, taxonomy: Taxonomy): Value {
  return html`
<div class="narrow">
<h1 class="small">Publish a resource</h1>
<p>A moderator reviews every submission before it appears. You do not need an account.</p>
<noscript><p class="note">This form needs JavaScript. You can also use <code>map publish</code>.</p></noscript>
<form class="stack" data-publish novalidate>
  <div class="errors" role="alert" tabindex="-1" data-errors hidden></div>
  <fieldset class="choices"><legend>Source</legend>
    <label><input type="radio" name="source" value="form" checked> Write here</label>
    <label><input type="radio" name="source" value="repository"> GitHub repository</label>
    <label><input type="radio" name="source" value="upload"> Upload files</label>
  </fieldset>
  <label>Type <select name="type" required>${RESOURCE_TYPES.map((info) => html`<option value="${info.type}">${info.label}</option>`)}</select></label>
  <div class="stack" data-source="form">
    <label>Name <input name="name" maxlength="100" autocomplete="off"></label>
    <label>Category <select name="category"><option value="">Choose a category</option>${activeCategories(taxonomy).map((category) => html`<option value="${category.id}">${category.id.includes("/") ? `\u00a0\u00a0${category.name}` : category.name}</option>`)}</select></label>
    <label>Description <textarea name="description" rows="2" maxlength="1024"></textarea><small>One or two sentences. For a skill, say when an agent should use it.</small></label>
    <label>Content <textarea name="content" rows="12" class="mono" spellcheck="false"></textarea><small>Markdown.</small></label>
    <label>License <input name="license" value="MIT" maxlength="64" autocomplete="off"><small>An <a href="https://spdx.org/licenses/">SPDX identifier</a>, such as MIT or CC-BY-4.0.</small></label>
    <details><summary>More options</summary><div class="stack">
      <label>Version <input name="version" value="1.0.0" maxlength="64" autocomplete="off"></label>
      <label>Tags <input name="tags" maxlength="200" autocomplete="off"><small>Separated by commas.</small></label>
      <label>Id <input name="id" maxlength="128" autocomplete="off"><small>Made from the name if empty. Patterns need <code>category/name</code>.</small></label>
    </div></details>
  </div>
  <div class="stack" data-source="repository" hidden>
    <label>Repository URL <input name="repository" type="url" placeholder="https://github.com/owner/repo/tree/main/skills/example" autocomplete="off"><small>A public directory that contains the resource and its metadata. <a href="/docs/registry/publishing">See the format</a></small></label>
  </div>
  <div class="stack" data-source="upload" hidden>
    <label>Files <input name="files" type="file" multiple><small>For example SKILL.md, or README.md and map.yaml. At most 100 files and 512 KB.</small></label>
    <label>Id <input name="uploadId" maxlength="128" autocomplete="off" placeholder="code-review"></label>
  </div>
  <fieldset class="choices"><legend>Author</legend>
    <label><input type="radio" name="attribution" value="anonymous" checked> Anonymous</label>
    <label><input type="radio" name="attribution" value="name"> Name or pseudonym</label>
    ${view.account !== undefined
      ? html`<label><input type="radio" name="attribution" value="github"> GitHub: ${view.account.login}</label>`
      : view.signInAvailable && html`<a href="${signInLink(view)}">Sign in to use your GitHub identity</a>`}
  </fieldset>
  <label data-author hidden>Name or pseudonym <input name="author" maxlength="60" autocomplete="off"><small>Shown as "name not confirmed".</small></label>
  <label class="hp" aria-hidden="true">Website <input name="website" tabindex="-1" autocomplete="off"></label>
  <label class="check"><input type="checkbox" name="rights"> I may publish this content under the stated license</label>
  <div><button class="button primary">Submit for review</button></div>
</form>
</div>`;
}

export function statusPage(submission: Submission, events: readonly Event[], justCreated: boolean): Value {
  return html`
<div class="narrow">
<p class="meta">Submission</p>
<h1 class="small">${submission.ref} ${submission.version}</h1>
${justCreated && html`<p class="note">Your submission was received. Save this page's address. It is the only way to check the status without an account.</p>`}
<p><strong>${STATE_LABEL[submission.state]}</strong></p>
${submission.state === "published" && html`<p><a href="${resourceUrl(submission.ref, submission.version)}">Open the resource</a></p>${copyable(`map add ${submission.ref}@${submission.version}`)}`}
${submission.state === "changes-requested" && html`<p>Make the changes and <a href="/publish">submit again</a>.</p>`}
${timeline(events)}
<h2>Automated checks</h2>
${checkTable(submission.checks)}
</div>`;
}

export function timeline(events: readonly Event[], actors = false): Value {
  return events.length > 0 && html`<ol class="timeline">${events.map((event) => html`<li>${date(event.at)} <strong>${event.action}</strong>${event.version !== undefined && actors && html` ${event.version}`}${actors && html` by ${event.actor}`}${event.note !== "" && html`<p>${event.note}</p>`}</li>`)}</ol>`;
}

export function mySubmissionsPage(submissions: readonly Submission[]): Value {
  return html`<div class="narrow"><h1 class="small">Your submissions</h1>${submissions.length === 0
    ? html`<p>Nothing yet. <a href="/publish">Publish a resource</a></p>`
    : html`<ul class="files">${submissions.map((submission) => html`<li><a href="/submissions/${submission.id}">${submission.ref} ${submission.version}</a><span>${STATE_LABEL[submission.state]}</span></li>`)}</ul>`}</div>`;
}

export const REPORT_REASONS: Readonly<Record<string, string>> = {
  malicious: "Malicious or unsafe",
  copyright: "Copyright or license problem",
  impersonation: "Impersonation",
  spam: "Spam",
  broken: "Incorrect or broken",
  other: "Something else",
};

export function reportPage(ref: string, sent: boolean): Value {
  return html`<div class="narrow"><h1 class="small">Report ${ref}</h1>${sent
    ? html`<p>Thank you. A moderator will look at it.</p><p><a href="${resourceUrl(ref)}">Back to the resource</a></p>`
    : html`<form class="stack" method="post">
  <label>Reason <select name="reason">${Object.entries(REPORT_REASONS).map(([value, label]) => html`<option value="${value}">${label}</option>`)}</select></label>
  <label>Details <textarea name="detail" rows="5" maxlength="2000" required></textarea><small>Do not include personal information.</small></label>
  <label class="hp" aria-hidden="true">Website <input name="website" tabindex="-1" autocomplete="off"></label>
  <div><button class="button primary">Send report</button></div>
</form>
<p class="quiet">For a vulnerability in MAP itself, follow the <a href="/docs/trust/reporting">security policy</a> instead.</p>`}</div>`;
}

export function signInPage(view: View, returnTo: string, github: boolean, devAccounts: readonly { readonly login: string }[]): Value {
  const { t } = view;
  return html`<div class="narrow"><h1 class="small">${t("Sign in")}</h1>
<p>${view.submissions
    ? t("You need an account only to vote or to publish under your GitHub name. MAP stores your GitHub id and username, and nothing else from your account.")
    : t("Sign in to vote with one click. A vote is a 👍 reaction that MAP adds to the resource's thread on GitHub in your name. MAP can do nothing else in your account, and stores your session only in an encrypted cookie in this browser.")}</p>
${github && html`<form method="post" action="/auth/github"><input type="hidden" name="return" value="${returnTo}"><button class="button primary">${icon("github")}${t("Continue with GitHub")}</button></form>`}
${devAccounts.length > 0 && html`<h2>${t("Development sign-in")}</h2><p>${t("Available only on this computer.")}</p>${devAccounts.map(({ login }) => html`<form method="post" action="/auth/dev"><input type="hidden" name="return" value="${returnTo}"><input type="hidden" name="login" value="${login}"><button class="button">${login}</button></form>`)}`}
${!github && devAccounts.length === 0 && html`<p>${t("Sign-in is not configured on this server.")}</p>`}</div>`;
}

export function errorPage(status: number, message: string, details: readonly string[], t: Translate): Value {
  return html`<div class="narrow"><h1 class="small">${t(status === 404 ? "Not found" : "That did not work")}</h1><p>${t(message === "Not found" ? "This page does not exist" : message)}</p>${details.length > 0 && html`<ul>${details.map((detail) => html`<li>${detail}</li>`)}</ul>`}<p><a href="/">${t("Back to search")}</a></p></div>`;
}
