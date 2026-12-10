# Decisions

Architecture Decision Records (ADRs) for AI-related choices: RAG vs fine-tuning,
which retrieval strategy, when to add memory, model routing policy. One file per
decision, named `NNNN-short-title.md`, stating context, options, decision, and
consequences. `map explain <pattern-id>` gives the trade-off material to cite.

Use YAML frontmatter for machine-readable identity and lifecycle state. Copy
`ADR_TEMPLATE.md` in newly initialized workspaces, and do not rewrite accepted
decisions in place when their meaning changes; supersede them with a new ADR.

Read the matching record in `.map/decisions/` before changing an area it covers.

| Record | Decision | Status |
|---|---|---|
| [ADR-0001](0001-human-and-ai-readable-contracts.md) | Human- and AI-readable project contracts | accepted |
| [ADR-0002](0002-framework-neutral-deterministic-core.md) | Framework-neutral deterministic core | accepted |
| [ADR-0003](0003-stable-pattern-identity-and-schema.md) | Stable pattern identity and schema | accepted |
| [ADR-0004](0004-versioned-cli-json-contracts.md) | Versioned CLI JSON contracts | accepted |
| [ADR-0005](0005-static-analysis-before-assisted-analysis.md) | Static analysis before assisted analysis | accepted |
| [ADR-0006](0006-mcp-as-a-separate-adapter.md) | MCP as a separate adapter | accepted |
| [ADR-0007](0007-agent-skills-and-trust-model.md) | Agent Skills management and trust model | proposed |
| [ADR-0008](0008-unified-resource-model.md) | Unified resource model | proposed |
| [ADR-0009](0009-dot-map-as-canonical-store.md) | The .map directory is the canonical store | proposed |
| [ADR-0010](0010-immutable-releases-and-derived-indexes.md) | Immutable releases and derived indexes | proposed |
| [ADR-0011](0011-verification-trust-model.md) | Verification trust model | proposed |
| [ADR-0012](0012-community-identity-and-moderation.md) | Community identity and moderation | proposed |
| [ADR-0013](0013-core-package-and-workspace-root.md) | Core package and workspace root | proposed |
| [ADR-0014](0014-github-for-publishing-and-votes.md) | GitHub for publishing and votes | proposed |
| [ADR-0015](0015-linked-skills.md) | Linked skills | proposed |
