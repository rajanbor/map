---
kind: decision
id: adr-0009-dot-map-as-canonical-store
title: The .map directory is the canonical store
status: proposed
date: 2026-12-09
owners: [rajanbor]
tags: [architecture, registry, workspace]
priority: high
targets: [agents, claude, gemini, cursor, copilot]
---

# ADR-0009: The .map directory is the canonical store

## Context

The registry's own patterns lived in `library/`, while projects kept adopted resources in
`.map/`. The same concept had two homes.

## Problem

The central registry and an ordinary project need the same layout, but a project's private
resources must never be published by accident.

## Alternatives

- **Separate layouts.** Safe, but tools need two loaders.
- **Same layout, behavior guessed from the repository.** Fragile.
- **Same layout, explicit role.** Chosen.

## Decision

Resources live in `.map/<type directory>/<id>`. `map.config.json` gains
`registry.role`: `consumer` (default) or `publisher`. Registry builds and the server refuse
a workspace that is not a `publisher`. Configuration keeps its existing JSON file instead of
adding a second `map.yaml` at the root. The taxonomy is `.map/taxonomy.yaml`.

JSON Schemas stay in `library/schemas` because their `$id` URLs are public.

`map sync` does not inline resource content into agent files. It writes an index of
references and paths, so agents read a resource only when the task calls for it.

## Consequences

- One loader serves the CLI, registry, MCP adapter, and CI.
- Links to `library/patterns/...` on GitHub need updating.

## Security implications

The explicit role prevents accidental publication. Agents see an index, not instructions
from every installed resource.

## Migration

Files moved with `git mv`, so history follows them. `library/patterns/README.md` points to
the new location.

## Verification

- A test asserts that a consumer workspace cannot be indexed.
- CI runs `map sync --check` and the relative link check.
