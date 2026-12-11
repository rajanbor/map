# MAP Registry Specification (v1)

| | |
|---|---|
| **Status** | Implemented |
| **Owner** | @rajanbor |

The **registry** is the machine-readable form of the MAP catalog: one JSON artifact,
`registry.json`, compiled from this repository's content and published with every
release. Tools — the [MAP CLI](https://github.com/rajanbor/map/tree/main/packages/cli), the website,
AI agents — consume the registry, never the Markdown directly. The Markdown
stays the human source of truth; the registry is its build output.

## Where it comes from

`library/scripts/build-registry.ts` merges two sources:

1. **`library/ROADMAP.md`**, the target catalog. Every listed pattern becomes an entry in
   `patterns` with its status (`planned`, `in-progress`, `published`).
2. **`.map/`**, the written resources of every type. Each one becomes a release. A written
   pattern also replaces its roadmap entry.

```bash
node library/scripts/build-registry.ts
```

```bash
node library/scripts/build-registry.ts --check
```

The build fails if a resource is invalid or lacks a version, license, or category, if a
`related` id does not resolve, or, with `--previous <registry.json>`, if the content of a
published version changed. CI runs `--check` on every pull request.

The [registry server](../../../docs/registry/hosting.md) produces the same document at
`/registry.json`, with community resources and without file content.

## Where it is published

The website serves the current index, which changes with every merge. The CLI uses it:

```
https://map.boringcode.com/registry.json
```

Every release also attaches `registry.json`, with file content, to the GitHub Release. The
stable latest-release URL is:

```
https://github.com/rajanbor/map/releases/latest/download/registry.json
```

or pin a version:

```
https://github.com/rajanbor/map/releases/download/v0.4.0/registry.json
```

## Format

```jsonc
{
  "schemaVersion": 1,              // integer; bumped only on breaking changes
  "generatedAt": "2026-07-07T12:00:00.000Z",
  "source": {
    "repository": "https://github.com/rajanbor/map",
    "version": "0.4.0"             // the repo VERSION the registry was built from
  },
  "categories": ["retrieval", "memory", "agents", "security", "context",
                 "evaluation", "performance", "routing", "tool-calling",
                 "observability"],
  "patterns": [
    {
      // Always present
      "id": "retrieval/chunking",  // canonical id: <category>/<slug>
      "name": "Chunking",
      "category": "retrieval",
      "status": "published",       // "published" | "in-progress" | "planned"

      // Present when the pattern is written (from pattern.yaml)
      "summary": "Split documents into smaller, self-contained units …",
      "maturity": "established",
      "alsoKnownAs": ["Text splitting", "Document segmentation"],
      "score": {                   // MAP Score, 1..5 each (docs/specs/map-score.md)
        "complexity": 2,
        "latency": 5,
        "cost": 5,
        "accuracyImpact": 5,
        "productionReadiness": 5
      },
      "whenToUse": ["…"],
      "whenNotToUse": ["…"],
      "related": ["retrieval/reranking", "…"],   // ids, always resolvable
      "references": ["https://arxiv.org/abs/2005.11401"],

      // Embedded pattern files, so tools can scaffold offline (`map add`)
      "files": {
        "prompt.md": "…full contents…",
        "acceptance.md": "…full contents…"
      }
    }
  ]
}
```

### Resource fields

These optional fields were added to schema version 1. Consumers that read only `patterns`
are not affected.

| Field | Contents |
|---|---|
| `releases` | Published versions of every resource type: reference, version, digest, author, manifest, and files. A server leaves out `files`. A linked skill (`origin: "linked"`) has `link` instead: the repository, commit, path, and digest of every file. See [link files](../schemas/link.md). |
| `taxonomy` | Categories and search synonyms from `.map/taxonomy.yaml` |
| `verifications` | [Signed verification records](../schemas/verification-record.md) |
| `revocations` | Withdrawn versions, with the reason and date |

A consumer must compare downloaded files with the release digest, and must treat a
resource as verified only after checking the record's signature against a trusted key.

## Compatibility rules

- **Within `schemaVersion: 1`, changes are additive only.** New optional fields may
  appear on entries; consumers must ignore fields they don't know.
- Field removals, renames, or meaning changes bump `schemaVersion`.
- `id` values are stable. Renaming a pattern id is a breaking content change and goes
  through a deprecation note in the release.
- `files` currently embeds `prompt.md` and `acceptance.md` verbatim. If the catalog
  grows enough that embedding bloats the artifact, v2 may switch to per-file URLs —
  that is a schema bump, not a silent change.

## Consumers

| Consumer | How |
|----------|-----|
| MAP CLI | Ships a snapshot of `registry.json` bundled at build time; `map update` refreshes from the website, and content is downloaded when it is needed; `MAP_REGISTRY` (path or URL) overrides both — which is also how you develop against a local map checkout (`MAP_REGISTRY=…/map/dist/registry.json`). |
| Registry website | Builds its index from the same release files. |
| MCP server | Reads the registry that the CLI has cached. |
| Agents / scripts | Fetch the URL above; `map list --json` is a convenience view of the same data. |
