# Resource lockfile v1

`.map/map.lock` records resources installed with `map add`. Commit it, so that
`map verify` can detect changed files and `map update` knows what to update.

Machine contract: [`map-lock.schema.json`](../../schemas/map-lock.schema.json).

| Field | Required | Meaning |
|---|---|---|
| `lockfileVersion` | yes | Always `1`. |
| `resources` | yes | Map from `<type>/<id>` to an entry. |
| `version`, `integrity` | yes | Exact version and content digest. |
| `registry` | yes | Registry the release came from. |
| `requested` | no | Range the user asked for. Absent when installed only as a dependency. |
| `dependencies` | yes | References this resource needs. |
| `files` | yes | Files MAP wrote. Updates and removal touch only these. |
| `approvals` | yes | `{ scripts, risky }`: what the user approved. |

`skills.lock.json` is a separate file. It tracks skills copied from Git sources into agent
directories such as `.claude/skills`; see [Skills lockfile v1](skills-lock.md).

## Example

See [`pinned.json`](../../schemas/fixtures/map-lock/valid/pinned.json). Invalid fixtures
cover an unpinned version, a path that leaves the directory, and a missing digest.

## Compatibility

New in this release. Patterns added by earlier CLI versions have a `pattern.json` and no
lockfile entry. They still validate, and `map add --force` replaces them after a backup.
