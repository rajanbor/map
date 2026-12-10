# Architecture

`.map/` is the source of truth for resources. One core package defines what a resource is,
and every interface uses it.

```text
  .map/ (resources, taxonomy)          submission (website, CLI, API)
        │                                     │
        │ validate                            │ validate, scan, human review
        └──────────────┬──────────────────────┘
                       ▼
          immutable release files + digests
                       │  (rebuildable)
                       ▼
        registry index ──► search, website, API, registry.json
                                              │
                              CLI, MCP ◄──────┘  check digest, signature, revocation
```

| Package | Responsibility |
|---|---|
| [`packages/core`](../packages/core/src) | Resource types and manifests, YAML and JSON Schema validation, taxonomy, search, audit, releases, verification, dependency resolution, installation, lockfiles. No terminal, HTTP server, or MCP code. |
| [`packages/cli`](../packages/cli/src) | The `map` command: project detection, planning, agent files, and thin handlers over core. |
| [`packages/mcp`](../packages/mcp/src) | Read-only MCP tools over the same functions. |
| [`packages/registry`](../packages/registry/src), [`packages/score`](../packages/score/src) | Small contracts that are already published on npm. |
| [`apps/registry`](../apps/registry/src) | Website, API, and moderation. Operational data is in SQLite. |
| [`library/`](../library) | JSON Schemas, guides, templates, and the static registry build. |

The reasons are recorded in [decisions 0008 to 0013](../.map/decisions/README.md). The
audit of the previous structure and the migration plan are in the
[platform evolution plan](../.map/architecture/platform-evolution.md).

## Setting up a project

`map init` reads a project as data, plans configuration, and writes only files it owns or
the user approved. It never runs project code, skill scripts, or a language model.

```text
                 project files (read as data)
                            │
            ┌───────────────┴────────────────┐
            ▼                                ▼
     Project Profiler                  AI concept scan
     (stack + agents)            (dependency manifests)
            │                                │
            ▼                                ▼
  skill rules + profiles           pattern rule table
            │          skill catalog          │
            │   (git/local sources, audit)    │
            └──────────────┬──────────────────┘
                           ▼
                        Planner ── map plan (read-only)
                           │
                           ▼
                    map init (apply)
        ┌──────────────────┼────────────────────┐
        ▼                  ▼                    ▼
   .map/ workspace   context compiler     skill installer
   (source of        (map sync, with      (lockfile, safe
    truth)            ownership hashes)    project writes)
```

## CLI modules

| Module | Responsibility |
|---|---|
| `project/` | Project Profiler: bounded traversal, evidence with `confirmed`/`probable` certainty, nested workspaces. `detect.ts` derives `map init` config facts from it. |
| `agents/` | One table of supported agents: detection markers, instruction target, skills directory, shared-directory rules. |
| `analyzer/`, `recommendation/` | AI-architecture concept scan from dependency manifests and the pattern rule table (`map scan`, `map suggest`). |
| `skills/`, `resources/` | Use cases for Agent Skills and for registry resources. The shared logic is in core. |
| `profiles/` | Development profiles as data: skill names, pattern ids, conventions. |
| `plan/` | Planner (`buildPlan`) and the non-destructive workspace apply step used by `map init`. |
| `compiler/` | `.map/` → agent instruction files, with content-hash ownership and conflict detection. |
| `knowledge/`, `graph/` | Pattern registry loading (bundled snapshot, user cache, override) and the relationship graph. |
| `config/`, `scaffold/`, `storage/`, `reporting/` | `map.config.json` parsing, template rendering, filesystem port, output. |
| `cli/` | Commander wiring and thin command handlers. |

## Boundaries and rules

- **Deterministic core** ([ADR-0002](../.map/decisions/0002-framework-neutral-deterministic-core.md)).
  Identical inputs give identical outputs; JSON arrays have documented ordering.
- **Static analysis first** ([ADR-0005](../.map/decisions/0005-static-analysis-before-assisted-analysis.md)).
  The profiler reads allowlisted marker files with size caps and never follows symlinks.
- **Versioned JSON** ([ADR-0004](../.map/decisions/0004-versioned-cli-json-contracts.md)).
  `--json` output carries `schemaVersion` and `kind`; schemas live in
  [`library/schemas`](../library/schemas/).
- **Skills trust model** ([ADR-0007](../.map/decisions/0007-agent-skills-and-trust-model.md)).
  See [skills.md](skills.md#security-model).
- **Resources and trust** ([ADR-0008](../.map/decisions/0008-unified-resource-model.md),
  [ADR-0011](../.map/decisions/0011-verification-trust-model.md)).
  See the [security model](trust/security-model.md).
- **Network.** Resource commands contact the registry server only to download a release
  that the cached index does not embed, or to publish. Only git skill sources (`map skills …`, `map plan`, `map init` when no
  cache exists or `--refresh` is given) and `map update` (pattern registry) use the
  network. `--no-skills` and `MAP_OFFLINE=1` make every command offline.

## Trust levels

| Level | Examples | Treatment |
|---|---|---|
| Built-in metadata | agent table, profiles, rule tables, bundled registry snapshot | Trusted; reviewed in this repository. |
| User configuration | `map.config.json`, chosen skill sources | Validated (paths, URLs, refs); followed as the user's intent. |
| External content | fetched skills, downloaded registry | Untrusted: structurally validated, audited, never executed. |
| Approved skills | entries in `skills.lock.json` | Installed as files only; approval grants no permission to run code. |
| Executable scripts | `scripts/` in skills | Never run by MAP; execute bit kept only with `--allow-scripts`. |
