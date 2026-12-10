---
kind: decision
id: adr-0015-linked-skills
title: Linked skills
status: proposed
date: 2026-12-10
owners: [rajanbor]
tags: [registry, skills, licensing, security]
priority: normal
targets: [agents, claude, gemini, cursor, copilot]
---

# ADR-0015: Linked skills

## Context

MAP should be the place where people find the AI skills that are worth using. Most of them
already have a home in their author's repository. Until now a resource had to be copied
into `.map/`, which needs a license that allows it, goes out of date, and takes the skill
away from its author.

## Alternatives

- **Copy skills into `.map/`.** One storage model, but with the problems above.
- **Link to the repository only.** Simple, but the content can change after the review, and
  `map add` could not promise what it installs.
- **Link and pin.** Chosen.

## Decision

`.map/links/*.yaml` lists skills by repository, path, and category
([link file v1](../../library/docs/schemas/link.md)). `pnpm links` pins each of them to a
commit and to a digest of every file in `.map/links.lock.json`. Both files are reviewed and
merged like any other change (ADR-0014).

The reference is `skill/<owner>/<name>`, so two authors can use the same name. The version
is the date of the author's last change, because most skills declare none.

Content is never copied into this repository. The website and the CLI download it from
GitHub at the pinned commit and compare every digest. MAP installs a skill only if its
license is a known open license. Others are listed with a link to the author.

This adds to ADR-0010: a linked version is as fixed as a stored release, but its files are
kept by the author.

## Consequences

- Authors keep their skills, credit, and license, and a contribution is a few lines.
- A new version appears only after a maintainer runs `pnpm links` and merges the result.
- If an author deletes a repository, new installs of its skills fail. Installed copies and
  the registry entry remain.
- Earlier CLI versions cannot install linked skills.

## Security implications

Linked content is untrusted, like every resource. The pin means that an author, or someone
who takes over the account, cannot change what MAP installs without a new review. Only
`api.github.com` and `raw.githubusercontent.com` are contacted, without following redirects.
The GitHub token is sent only to the API. Warnings from the scan are shown on the page, and
scripts need approval before installation.

## Verification

- Tests cover changed content, unsafe paths, links, limits, and licenses.
- CI validates every link file, and reads and scans new links before review.
