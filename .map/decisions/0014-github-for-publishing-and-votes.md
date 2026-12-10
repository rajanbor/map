---
kind: decision
id: adr-0014-github-for-publishing-and-votes
title: GitHub for publishing and votes
status: proposed
date: 2026-12-10
owners: [rajanbor]
tags: [registry, hosting, governance, votes]
priority: normal
targets: [agents, claude, gemini, cursor, copilot]
---

# ADR-0014: GitHub for publishing and votes

## Context

The public site should go live on Vercel. Vercel functions have no durable disk, and the
registry server keeps submissions, votes, and accounts in SQLite (ADR-0010).

## Alternatives

- **Host the full server on a machine with a disk.** Everything works, but accounts,
  moderation, and backups have to be operated from the first day.
- **Move operational data to a hosted database.** A second storage adapter, before there
  is any usage that needs it.
- **Use GitHub for content, review, accounts, and votes.** Chosen.

## Decision

The repository is the database. A resource is published by merging a pull request to
`main`, which deploys the site. Contributors target `main` directly; the separate `dev`
branch is no longer used.

A vote is a 👍 reaction on one closed issue for each resource, labelled `votes`. A workflow
creates the issues after a merge. Visitors vote on the site after signing in through a
GitHub App, or directly on GitHub.

This is the default. `MAP_SUBMISSIONS=1` keeps the server with its own submissions,
moderation, and database for people who host it themselves.

## Consequences

- The site needs no database and fits free plans. The merge is the approval, and GitHub
  keeps the discussion and history.
- GitHub allows one vote per account. Counts can be about five minutes old, and stay at
  the last known value when GitHub does not answer.
- The site shows the versions that are on `main`. Earlier versions stay in Git history and
  in the `registry.json` of GitHub releases.
- The site cannot create verification records, so resources are shown as not verified.

## Security implications

Write access to the repository is the permission to publish. Only maintainers can add
labels, so nobody else can create a vote thread.

A vote needs the visitor's GitHub token. The GitHub App has only the Issues permission and
is installed on this repository only, which limits what the token can do. The token stays
in an encrypted, HTTP-only cookie for at most eight hours and is revoked on sign-out. Pages
in shared caches never depend on the visitor.

## Verification

- Tests check that content cannot be added, that votes use the visitor's own token, that
  personal answers are not cached, and that the built function runs on its own.
- CI fails if a published version changes without a version bump.
