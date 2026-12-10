---
name: map-resource-authoring
description: Write or review a MAP resource (skill, pattern, workflow, knowledge, tool, policy, evaluation, specification, or reference implementation) so that it validates and can be published. Use when creating files under .map/, adding map.yaml or SKILL.md metadata, or preparing a registry submission.
license: CC-BY-4.0
metadata:
  title: MAP Resource Authoring
  version: "1.0.0"
  author: Missing AI Patterns
  category: documentation
  tags: authoring, metadata, publishing
  created: "2026-12-09"
  updated: "2026-12-09"
---

# MAP resource authoring

## Choose the type

| The content is | Type | Directory |
|---|---|---|
| Instructions an agent loads for a task | `skill` | `.map/skills/<id>/SKILL.md` |
| A reusable architecture decision with trade-offs | `pattern` | `.map/patterns/<category>/<id>/` |
| An ordered procedure with checkpoints | `workflow` | `.map/workflows/<id>/` |
| Facts and definitions, with no instructions | `knowledge` | `.map/knowledge/<id>/` |
| A tool and how to use it safely | `tool` | `.map/tools/<id>/` |
| Rules that must hold | `policy` | `.map/policies/<id>/` |
| Datasets, rubrics, or judge prompts | `evaluation` | `.map/evals/<id>/` |
| A contract that other work must follow | `specification` | `.map/specifications/<id>/` |
| Runnable code that demonstrates a pattern | `reference` | `.map/references/<id>/` |

If two types fit, choose the one that matches how the reader will use it.

## Write the metadata

Start with one Markdown file and frontmatter. Only `type` and `description` are required
for local use:

```markdown
---
type: knowledge
description: What the resource contains and when to use it.
---
```

Publishing also requires `version`, `license`, and at least one entry in `categories`.
Use `map.yaml` instead of frontmatter when the resource has several files. Skills keep
the Agent Skills format: `name` and `description` at the top level, and MAP fields
(`title`, `version`, `category`, `tags`, `updated`) as strings under `metadata`.

Do not add `verified`, `integrity`, or `votes`. The registry assigns those, and a manifest
that declares them is rejected.

## Write the content

1. State what the resource does in the first sentence.
2. Describe when not to use it.
3. Give steps or facts that a reader can check. Remove anything that restates the title.
4. Link sources for claims that are not common knowledge.
5. Keep credentials, personal data, and internal addresses out of every file.
6. Put long reference material in separate files and link to them.

## Check the result

```bash
map validate
map audit <type>/<id>
```

Fix every error. Read each audit finding and either remove the cause or explain in the
text why it is needed. Raise `version` whenever published content changes.

## Acceptance

- `map validate` reports no errors.
- The description tells a reader when to use the resource.
- The content has no hidden instructions, and bundled scripts are documented.
