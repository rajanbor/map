# Architecture

`.map/` is the canonical source of resources, decisions, and the taxonomy. Everything else
reads it or is derived from it.

| Path | Role |
|---|---|
| `.map/` | Resources, taxonomy, decisions, and agent rules. This is the source of truth. |
| `library/` | JSON Schemas, specifications, templates, the roadmap, and the registry build. |
| `packages/core` | Resource model, validation, search, trust, resolution, and installation. No terminal, HTTP, or MCP code. |
| `packages/cli` | The `map` command. |
| `packages/mcp` | Read-only MCP adapter. |
| `packages/registry`, `packages/score` | Registry v1 and MAP Score contracts, published on npm. |
| `apps/registry` | Website, API, submissions, votes, and moderation. |
| `apps/website` | The earlier static site, until `apps/registry` is deployed. |
| `docs/` | Product documentation, also served at `/docs`. |

## Data flow

```
.map/  ->  validation  ->  immutable releases  ->  registry.json and search index
                                                     -> website, API, CLI, MCP
submission  ->  checks  ->  moderator  ->  immutable release
```

Curated resources and community submissions become the same kind of release. A release is
never edited. Votes, accounts, submissions, and reports are operational data in SQLite.

The assessment and migration plan for this structure is in
`.map/architecture/platform-evolution.md`.
