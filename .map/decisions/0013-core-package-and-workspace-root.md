---
kind: decision
id: adr-0013-core-package-and-workspace-root
title: Core package and workspace root
status: proposed
date: 2026-12-09
owners: [rajanbor]
tags: [architecture, packages]
priority: normal
targets: [agents, claude, gemini, cursor, copilot]
---

# ADR-0013: Core package and workspace root

## Context

The audit, Git reader, installer, YAML parser, and schema validator lived in the CLI or in
scripts. The registry server and MCP adapter need the same behavior.

## Problem

Importing the CLI from a server drags in terminal code. Copying the code would let security
rules diverge.

## Alternatives

- **A package per concern** (validation, search, verification, specification). Clear names,
  but seven packages with one consumer pattern and shared releases.
- **One core package with modules.** Chosen. Modules can be split later if a consumer needs
  only one.

## Decision

The pnpm workspace root moves to the repository root. `packages/core` holds domain logic
without terminal, HTTP, or MCP code. `packages/cli`, `packages/mcp`, and `apps/registry`
depend on it. `registry` and `score` stay separate because their npm import paths are public.

The npm name `map` belongs to an unrelated package. The CLI keeps
`@missing-ai-patterns/cli` and its `map` executable.

## Consequences

- `pnpm` commands run from the repository root.
- Core is a new package to publish with the CLI.

## Security implications

One audit implementation protects local installs, submissions, and verification.

## Migration

`scripts/install.sh`, CI, and release workflows use the new paths. The CLI's public exports
do not change.

## Verification

- The MCP SDK appears only in `packages/mcp`.
- Existing CLI tests pass from the new location.
