# Platform evolution: assessment and migration plan

Written before the structural change it describes (December 2026). Decisions are in
[`.map/decisions`](../decisions/) (ADR-0008 to ADR-0013).

## What existed

Baseline: branch `feat/environment-manager` (pull request 115) on top of `main`. The
`dev` branch is an abandoned snapshot from July 2026. 225 tests passed, 9 schema
contracts and 96 catalog entries validated.

| Area | State |
|---|---|
| Pattern library (`library/patterns`) | 5 published patterns, 91 roadmap entries, JSON Schema enforced. |
| Reference code (`library/reference`) | 4 small implementations, 3 with tests. |
| CLI (`tooling/packages/cli`) | Detect, plan, init, sync, pattern catalog, Agent Skills from Git. |
| Shared packages | `registry` (wire contract), `score` (MAP Score). Published on npm. |
| Trust primitives | Bare-Git reader, content audit, atomic installs, integrity digests. |
| Website (`apps/website`) | Static page rendering published patterns from `registry.json`. |

## Problems

1. **Two resource systems.** Patterns use `pattern.yaml`, slash ids, and
   `registry.json`. Skills use `SKILL.md`, Git sources, and `skills.lock.json`. They share
   no metadata, versioning, search, or lockfile. Other resource types have no model.
2. **`.map` is not canonical.** The registry's own content is in `library/`, outside it.
3. **No versions.** Patterns carry no version, so nothing can be pinned or verified.
4. **Categories are hardcoded** in the registry builder, the schema, and a TypeScript union.
5. **Two YAML parsers.** The registry builder has a private one that differs from the CLI's.
6. **Useful code is trapped in the CLI.** The audit, Git reader, installer, and schema
   validator are needed by a server and an MCP adapter.
7. **The workspace root is `tooling/`**, so an app cannot depend on the shared packages.
8. **Generated agent files are large** (about 16 KB each) because ADRs are inlined whole.
9. **No server**: no submissions, votes, moderation, verification, or API.

## Plan

| Step | Change | Compatibility |
|---|---|---|
| 1 | Move the workspace root to the repository root; `tooling/packages/*` becomes `packages/*`. | Package names, exports, and the `map` binary do not change. |
| 2 | Move `library/patterns` to `.map/patterns` and `library/reference` to `.map/references`. | Pattern ids do not change. GitHub links to old paths break; a pointer file remains. |
| 3 | Add `packages/core`: resource model, loader, taxonomy, search, integrity, audit, versions, verification. Move shared code there from the CLI. | The CLI re-exports what it exported before. |
| 4 | Extend `registry.json` with `releases`, `taxonomy`, `verifications`, and `revocations`. | `schemaVersion` stays 1 and the change is additive, so CLI 0.5.1 can still read it. |
| 5 | Extend the CLI to all resource types. Add `remove`, `diff`, `verify`, `audit`, `publish`. | Existing commands, flags, and bare pattern ids keep working. |
| 6 | Add `map.lock` for registry resources. | `skills.lock.json` stays as it is. It tracks a different thing: skills copied from Git into agent directories. |
| 7 | Add `apps/registry`: website, API, community features, moderation, verification. | `apps/website` stays until the new app is deployed. |
| 8 | Add `packages/mcp` (read-only) and shorten generated agent files. | `map sync` output changes; targets do not. |

## Risks

- **Branch order.** This work builds on pull request 115 and must merge after it.
- **Publishing private resources.** A project's `.map` must never be treated as a public
  catalog. Only a workspace that declares `registry.role: "publisher"` can be indexed.
- **Rollback.** Nothing is published or deployed by this change. Search indexes can be rebuilt
  from release files. The server's database cannot, and needs backups.
