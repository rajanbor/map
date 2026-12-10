---
kind: decision
id: adr-0010-immutable-releases-and-derived-indexes
title: Immutable releases and derived indexes
status: proposed
date: 2026-12-09
owners: [rajanbor]
tags: [registry, storage, versioning]
priority: normal
targets: [agents, claude, gemini, cursor, copilot]
---

# ADR-0010: Immutable releases and derived indexes

## Context

Published content must be pinnable and reproducible. A database that can be edited in place
would become a second source of truth.

## Problem

Curated resources arrive through Git. Community submissions arrive through the server. Both
need the same guarantees.

## Alternatives

- **Content in database rows.** Easy to query, easy to edit silently.
- **Open a pull request for each submission.** Reviewable, but requires a write token on the
  server and couples publication to GitHub. Can be added later as an export.
- **Append-only release files with a derived index.** Chosen.

## Decision

A release is one JSON file, `<type>/<id>/<version>.json`, with the manifest, files, and
SHA-256 integrity digest. It is created once with an exclusive write. Writing different
content for an existing version is an error. Synchronization reads the publisher's `.map/`,
creates missing releases, and is idempotent. The release file is written before the index.

The search index and `registry.json` are rebuilt from release files. SQLite holds
operational data only: accounts, votes, submissions, reviews, reports, and verification.

The server is one Node.js process with no web framework, using `node:http` and
`node:sqlite`. This follows the repository's dependency-light practice and deploys as one
unit.

## Consequences

- Changing a resource requires a version bump; CI and startup report it when forgotten.
- The release directory needs durable storage and backups.
- One process and SQLite suit the expected load. Horizontal scaling would need another
  storage adapter.

## Security implications

Release files are re-hashed when read. A file that does not match its digest is not served.

## Migration

None; releases did not exist. The database schema uses numbered migrations.

## Verification

- Tests cover idempotent sync, changed content without a bump, tampering, and rebuild.
