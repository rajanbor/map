# The .map directory

`.map/` holds a project's AI resources and knowledge as plain files in Git. `map init`
creates it. The CLI, the registry, and generated agent files all read from it.

| Path | Contents |
|---|---|
| `map.config.json` | Project configuration. [Reference](../library/docs/schemas/project.md) |
| `map.lock` | Installed registry resources: exact version, digest, and files. Commit it. |
| `skills.lock.json` | Agent Skills installed into agent directories. Commit it. |
| `skills/`, `patterns/`, `workflows/`, `knowledge/`, `tools/`, `policies/`, `evals/`, `specifications/`, `references/` | Resources, by type. A directory exists only when it is needed. |
| `links/`, `links.lock.json` | Only in a registry workspace: [skills that stay in their author's repository](../library/docs/schemas/link.md). |
| `agents/`, `architecture/`, `decisions/`, `prompts/`, `profiles/` | Project notes that are compiled into agent files. |
| `reports/`, `cache/` | Generated. Not committed. |

## Add a resource by hand

Create a Markdown file or a directory in the matching type directory. No registration
step is needed.

```bash
map validate
```

`map validate` checks every resource and works offline.

## Agent files

`map sync` writes `CLAUDE.md`, `AGENTS.md`, and similar files from the project notes. It
adds a short list of the available resources with their paths, so that an agent can open
one when a task needs it. The full content of resources is not copied.

## Project or publisher

The same format serves two roles. A normal project uses `.map/` for itself. A repository
that publishes a registry sets this in `map.config.json`:

```json
{ "registry": { "role": "publisher" } }
```

A publisher's resources need a version, license, and category, and its `.map/` also
contains `taxonomy.yaml`.
