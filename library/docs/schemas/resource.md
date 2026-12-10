# Resource manifest v1

Every MAP resource has the same metadata, whatever its type. Write it as `map.yaml` in the
resource directory, or as YAML frontmatter in a Markdown file.

Machine contract: [`resource.schema.json`](../../schemas/resource.schema.json).

## Source forms

| Form | Use it for |
|---|---|
| Frontmatter with `type` in one Markdown file | A small resource |
| `map.yaml` next to the content | A resource with several files |
| Agent Skills frontmatter in `SKILL.md` | Skills; no second file is needed |
| `pattern.yaml` | Patterns; see [Pattern Schema v1](pattern.md) |

All four normalize to the same model. In a `SKILL.md`, MAP reads `title`, `version`,
`author`, `category`, `tags`, `created`, and `updated` from the `metadata` map, so the file
stays a valid Agent Skill.

## Fields

| Field | Required | Meaning |
|---|---|---|
| `description` | yes | What the resource is and when to use it. |
| `type` | in frontmatter | `skill`, `pattern`, `workflow`, `knowledge`, `tool`, `policy`, `evaluation`, `specification`, or `reference`. Must match the directory. |
| `id` | no | Must match the directory name, which is the default. |
| `name` | no | Display name. Defaults to the id in title case. |
| `version` | to publish | Semantic version. Published content never changes under the same version. |
| `license` | to publish | SPDX identifier, for example `MIT`. |
| `categories` | to publish | Ids or aliases from [`.map/taxonomy.yaml`](taxonomy.md). |
| `updated` | to publish from a repository | Date in `YYYY-MM-DD` form; it becomes the release date. |
| `author` | no | `{ type: anonymous \| name \| github, name, url }`. This is a statement by the author. The registry shows its own attribution. |
| `tags`, `aliases` | no | Used by search. |
| `dependencies` | no | `<type>/<id>` with an optional range: `1.2.3`, `^1.2.3`, `~1.2.3`, `>=1.2.3`, or `*`. |
| `related` | no | `<type>/<id>` references. |
| `compatibility` | no | Requirements in plain language. |
| `source` | no | HTTPS URL of the source repository. |
| `created` | no | Date in `YYYY-MM-DD` form. |
| `lifecycle` | no | `{ status: experimental \| active \| deprecated, reason, replacedBy }`. |
| `entrypoint` | no | Main Markdown file. Defaults to `README.md`, or `SKILL.md` for skills. |
| `specVersion` | no | Always `1`. |
| `spec` | no | Fields specific to the type. |

Unknown fields are errors. Use an `x-` prefix for experiments. `verified`, `integrity`,
`checksum`, `signature`, and `votes` are rejected, because only a registry can assign them.

## Example

```yaml
type: workflow
description: Steps to release a package with a verified build.
version: 1.0.0
license: MIT
categories: [automation/ci-cd]
```

See [`complete.json`](../../schemas/fixtures/resource/valid/complete.json) for every field.
Invalid fixtures cover self-declared verification, a missing description, an insecure
source URL, and a range used as a version.

## Compatibility

New in this release. Existing `pattern.yaml` and `SKILL.md` files remain valid.
