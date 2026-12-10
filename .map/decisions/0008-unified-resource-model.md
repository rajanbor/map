---
kind: decision
id: adr-0008-unified-resource-model
title: Unified resource model
status: proposed
date: 2026-12-09
owners: [rajanbor]
tags: [resources, schema, compatibility]
priority: high
targets: [agents, claude, gemini, cursor, copilot]
---

# ADR-0008: Unified resource model

## Context

Patterns and skills have separate formats, identities, and lockfiles. Adding knowledge,
workflows, tools, and policies the same way would give each type its own system.

## Problem

Every interface needs one definition of a resource, but authors should not have to abandon
the Agent Skills format or Pattern Schema v1, and a small resource should stay small.

## Alternatives

- **One new manifest for everything.** Simple to parse, but breaks existing patterns and
  makes every Agent Skill carry a second file.
- **A schema per type with no shared base.** What exists today; it does not scale.
- **One normalized model with several accepted source forms.** Chosen.

## Decision

`packages/core` defines one normalized `Resource`. Loaders accept three source forms:

1. `map.yaml` next to the content;
2. Markdown frontmatter in the entrypoint, including plain Agent Skills `SKILL.md`;
3. `pattern.yaml` (Pattern Schema v1) for patterns.

A canonical reference is `<type>/<id>`, for example `pattern/retrieval/chunking`. A bare
pattern id still resolves. When a bare id could mean two resources, resolution fails and
lists both. Types are rows in one table, so a new type is data plus an optional `spec`.

Verification status is not a manifest field. A manifest that declares one is rejected.

Agent Skills live in `.map/skills`; agent directories such as `.claude/skills` hold
installed copies.

## Consequences

- Skills and patterns share versions, search, audit, `map.lock`, and registry entries.
- `skills.lock.json` (ADR-0007) remains for skills copied from Git into agent directories.
- Three source forms mean three small adapters to maintain.
- Pattern-specific fields are carried under `spec` in the normalized form.

## Security implications

All manifests are untrusted input. Unknown fields are errors, paths are checked, and YAML
keys that could alter object prototypes are rejected.

## Migration

Existing patterns gain a `version`. Workspaces that contain `pattern.json` from older CLI
versions still validate.

## Verification

- Every source form has tests that assert the same normalized shape.
- `library/schemas/resource.schema.json` has valid and invalid fixtures.
