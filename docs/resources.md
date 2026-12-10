# Resource format

A resource needs one thing to be valid in a project: a description. Publishing needs a
few more fields.

## The smallest resource

`.map/knowledge/naming-rules.md`:

```markdown
---
type: knowledge
description: How this project names files, branches, and database tables.
---
Use kebab-case for files.
```

The id comes from the file name, so this is `knowledge/naming-rules`.

## A skill

A skill is a standard [Agent Skill](https://agentskills.io): a directory with `SKILL.md`.
MAP adds no required fields. Optional MAP fields go under `metadata`.

```markdown
---
name: code-review
description: Review a change for bugs. Use when someone asks for a code review.
license: MIT
metadata:
  version: "1.0.0"
  category: engineering/testing
---
Read the whole diff first.
```

## A directory with a manifest

Use `map.yaml` when a resource has several files or should not contain frontmatter.

```yaml
type: workflow
name: Release checklist
description: Steps for a safe release.
version: 1.0.0
license: MIT
categories: [automation/ci-cd]
tags: [release]
dependencies:
  - knowledge/naming-rules@^1.0.0
```

The content goes in `README.md` next to it.

## Fields

| Field | Project | Publishing |
|---|---|---|
| `description` | required | required |
| `type` | from the directory, or stated | required |
| `version`, `license`, `categories` | optional | required |
| `name`, `author`, `tags`, `aliases`, `source`, `compatibility`, `dependencies`, `related`, `created`, `updated`, `lifecycle` | optional | optional |

An author cannot declare `verified` or similar fields. Validation rejects them, because
[verification](trust/verification.md) comes only from a signed record.

The complete definition, with valid and invalid examples, is the
[resource schema guide](../library/docs/schemas/resource.md).

## Versions

Versions follow [Semantic Versioning](https://semver.org). A published version never
changes. To change content, publish a new version. Dependencies accept exact versions and
the ranges `^1.2.0`, `~1.2.0`, and `>=1.2.0`.
