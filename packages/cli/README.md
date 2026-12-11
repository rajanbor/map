# @missing-ai-patterns/cli

The `map` command for Missing AI Patterns. It finds, checks, and installs reusable AI
resources, manages Agent Skills, and writes instruction files for coding agents from one
`.map/` directory.

```bash
npm install -g @missing-ai-patterns/cli
```

In your project:

```bash
map init
map update
map add skill/anthropics/pdf --dry-run
```

Documentation: [README](https://github.com/rajanbor/map#readme) ·
[commands](https://github.com/rajanbor/map/blob/main/docs/cli.md) ·
[getting started](https://github.com/rajanbor/map/blob/main/docs/getting-started.md) ·
[skills](https://github.com/rajanbor/map/blob/main/docs/skills.md) ·
[agents](https://github.com/rajanbor/map/blob/main/docs/agents.md) ·
[architecture](https://github.com/rajanbor/map/blob/main/docs/architecture.md).

## Environment variables

| Variable | Effect |
|---|---|
| `MAP_HOME` | Per-user directory for caches (default `~/.map`). |
| `MAP_OFFLINE=1` | Never use the network; use cached data only. |
| `MAP_REGISTRY` | Registry file to read (or URL for `map update`). |
| `MAP_REGISTRY_API` | Registry server for `publish`, and for `add` and `diff` instead of the one the index came from. |
| `MAP_TRUSTED_KEYS` | Signing keys to trust, separated by commas. |
| `MAP_REGISTRY_URL` | Default download URL for `map update`, instead of `https://map.boringcode.com/registry.json`. |

## Library use

`import { buildPlan, profileProject, loadCatalog } from "@missing-ai-patterns/cli"`
exposes the same planner, profiler, and skills use cases the commands use.

## License

[MIT](https://github.com/rajanbor/map/blob/main/LICENSE).
