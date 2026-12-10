<p align="center">
  <img src="library/assets/map-logo.png" alt="MAP logo" width="160" />
</p>

<h1 align="center">Missing AI Patterns</h1>

<p align="center">
  Find, check, install, and share reusable skills, patterns, workflows, and knowledge for AI tools.
</p>

<p align="center">
  <a href="https://github.com/rajanbor/map/actions/workflows/ci.yml"><img src="https://github.com/rajanbor/map/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/code-MIT-2ea44f" alt="Code license: MIT" /></a>
  <a href="LICENSE-CONTENT"><img src="https://img.shields.io/badge/content-CC_BY_4.0-blue" alt="Content license: CC BY 4.0" /></a>
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A520-43853d" alt="Node.js 20 or newer" />
</p>

## What is MAP?

MAP has three parts that use one resource format:

- **`.map/`**, a directory in your project that holds AI resources and project knowledge
  as plain files in Git.
- **The `map` command**, which detects your stack and coding agents, installs and checks
  resources, and writes the instruction files that Claude Code, Codex, Cursor, GitHub
  Copilot, and Gemini CLI read.
- **The registry**, a website and API to search, inspect, and vote on resources. New ones
  are published through pull requests.

A [read-only MCP server](docs/integrations/mcp.md) gives other AI clients access to the
same resources. MAP does not write application code, and it never runs the scripts inside
a resource.

## Why MAP?

- **Setup repeats.** Every new project needs the same agent instructions, skills, and
  conventions copied in by hand.
- **Instructions scatter.** `CLAUDE.md`, `AGENTS.md`, Cursor rules, and Copilot
  instructions drift apart. MAP keeps one source in `.map/` and generates the rest.
- **Skills are hard to manage.** Finding a skill, checking what it does, installing it
  for each agent, and updating it is manual. MAP does it with a lockfile and an audit.
- **Environments are hard to reproduce.** MAP pins skills to exact commits, so a
  teammate gets the same files.
- **Architecture standards get skipped.** MAP recommends patterns such as
  prompt-injection defense when it sees evidence that you need them.

## Quick start

Requirements: Git, Node.js 20+, and `pnpm` or `corepack`. MAP installs from this
repository (the 0.5.1 release on npm predates the features below).

```bash
git clone https://github.com/rajanbor/map.git
cd map && ./scripts/install.sh
```

Then, in your project:

```bash
cd my-project
map plan      # see what MAP would do — writes nothing
map init      # review, confirm, apply
map search rag
map add pattern/retrieval/chunking
```

To run the registry website on your computer, see
[Running a registry](docs/registry/hosting.md).

## How it works

```mermaid
flowchart TD
  A[Your project] --> B[map detect: stack and agents, with evidence]
  B --> C[map plan: recommended skills, patterns, and files]
  C --> D{You review}
  D -->|approve| E[map init: .map/ workspace, agent instructions, approved skills]
  E --> F[Your coding agent works with the prepared environment]
  F -.->|edit .map/| G[map sync keeps instruction files current]
```

1. MAP reads marker files and dependency manifests as data. It never runs your code.
2. It recommends skills from configured sources and patterns from its catalog, and
   says why, pointing at the file that triggered each recommendation.
3. You choose. Nothing is installed without your selection, and skills that bundle
   scripts need explicit approval.
4. MAP writes `.map/`, generates each agent's instruction file, installs the chosen
   skills into each agent's skills directory, and records them in a lockfile.

## Features

- **Project detection** — TypeScript, JavaScript, Python, Rust, Go, Java, PHP;
  Next.js, React, Vue, Angular, Express, NestJS, FastAPI, Django, WordPress, Tailwind
  CSS; Docker, Compose, GitHub Actions, PostgreSQL, Redis, Prisma, Drizzle; Vitest,
  Jest, pytest, Cargo, ESLint, Prettier, Ruff; nested workspaces in monorepos. Every
  signal is `confirmed` or `probable` and cites a file.
- **Resources** — nine types in [one format](docs/resources.md): search, install with
  dependencies, compare, update, and remove. `.map/map.lock` pins versions and digests.
- **Verification** — [signed review records](docs/trust/verification.md) for single
  versions, checked on your computer. An author cannot mark a resource as verified.
- **Registry** — website and [API](docs/registry/api.md) with typo-tolerant search and
  votes. New resources arrive through pull requests.
- **Agent Skills** — list, search, inspect, recommend, install, update, remove, and
  audit skills in the standard `SKILL.md` format, from any Git repository or local
  folder. Default source: [`rajanbor/skills`](https://github.com/rajanbor/skills).
- **Reproducible installs** — `.map/skills.lock.json` pins each skill to a commit SHA
  and a content digest; `map skills install` restores exactly that.
- **Security checks** — skills are read from Git without a checkout; symlinks, unsafe
  paths, and oversized files are rejected; scripts and risky content need approval;
  user files are never overwritten. See [the security model](docs/skills.md#security-model).
- **Development profiles** — `webapp`, `api`, `wordpress`, `python`, `rust`, `ai-app`,
  `security-first`, combinable.
- **Planner** — `map plan` shows detected facts, selected agents, recommendations,
  file changes, conflicts, and decisions you need to make; `--json` for automation.
- **Instruction generation** — one `.map/` source compiled into each agent's native
  file. Generated files carry a hash, so MAP detects hand edits and never replaces a
  file it did not write.
- **Pattern library** — a catalog of 96 AI engineering patterns, of which 5 are published
  with prompts and acceptance criteria, with trade-offs, failure modes, and relationships.
- **Health checks** — `map doctor`, `map sync --check`, and `map skills audit` for CI.

## Supported agents

| Agent | Detection | Instruction file | Skill installation |
|---|---|---|---|
| Claude Code | yes | `CLAUDE.md` | `.claude/skills` |
| OpenAI Codex | yes (`AGENTS.md` is probable) | `AGENTS.md` | `.agents/skills` |
| Cursor | yes | `.cursor/rules/map.mdc` | `.cursor/skills`, or shared `.claude/skills` |
| GitHub Copilot | yes | `.github/copilot-instructions.md` | `.github/skills`, or shared `.claude/skills` |
| Gemini CLI | yes | `GEMINI.md` | `.gemini/skills` (Gemini marks skills experimental) |

MAP does not manage agent settings such as permissions, hooks, MCP servers, or models.
Details and sources: [docs/agents.md](docs/agents.md).

## CLI reference

| Command | What it does |
|---|---|
| `map detect`, `map plan`, `map init` | Detect the project, show a plan, apply it. |
| `map sync [--check]` | Write agent instruction files from `.map/`. |
| `map search`, `map list`, `map show <ref>` | Find and read resources of every type. |
| `map add`, `map update`, `map diff`, `map remove` | Manage installed resources. |
| `map validate`, `map verify`, `map audit` | Check format, integrity, trust, and risky content. |
| `map publish <ref>` | Submit a resource to a registry for review. |
| `map skills …` | Manage Agent Skills from Git repositories. |
| `map scan`, `map suggest` | Detect AI architecture and suggest patterns. |
| `map doctor`, `map optimize` | Check the workspace and its context size. |

Every option is in the [command reference](docs/cli.md). Add `--json` for versioned
machine-readable output. Exit code 0 means success; 1 means an error, a conflict, a missing
approval, or a failed check. Older command names still work.

## Use cases

The outputs below were produced by running MAP on small sample projects.

### 1. A Next.js application with Claude Code

```bash
cd shop            # package.json with next, react, tailwindcss; CLAUDE.md you wrote
map plan
```

MAP detects TypeScript, Next.js, React, and Tailwind CSS from `package.json`, and
Claude Code from `CLAUDE.md`. It recommends `design-guardrails` (evidence: `next`,
`react`, `tailwindcss` in `package.json`), notes that the skill bundles one script, and
reports that no configured skill covers pull-request review even though GitHub Actions
are present. It also reports that your `CLAUDE.md` was not written by MAP and will be
kept.

```bash
map init --yes --profile webapp --skills design-guardrails --allow-scripts
```

This creates `.map/` with a `profiles/webapp.md` conventions file, installs the skill
into `.claude/skills/design-guardrails`, pins it in `.map/skills.lock.json`, and leaves
your `CLAUDE.md` untouched. To let MAP generate `CLAUDE.md`, move your notes into a
file under `.map/` and run `map sync --force` (a backup is kept).

### 2. A Python project

```bash
map plan --agents claude     # pyproject.toml with fastapi, pytest, [tool.ruff]
```

MAP recommends `python-project` because `pyproject.toml` exists, and lists the
scripts it bundles (`scripts/scaffold.sh`). Installing it with
`map skills add python-project --allow-scripts` copies the skill into
`.claude/skills/`. That is all MAP does: it does not run the scaffold script, add
Ruff or mypy to your project, or change `pyproject.toml`. When you ask Claude Code to
set up linting or tests, Claude reads the skill and follows its workflow. MAP also
reports that FastAPI suggests an API security review, for which no skill is
configured.

### 3. An existing WordPress site

```bash
map detect
```

MAP confirms WordPress from `wp-config.php`, the `wp-content/` directory, and a theme
`style.css` header, and marks PHP as only *probable* when there is no
`composer.json`. It recommends `wordpress-security-audit` and
`wordpress-tailwind-theme`. Limits: detection stops three directories deep, does not
read plugin code, and cannot tell which WordPress version or plugins are running in
production — the audit skill asks for that, and should only be used on sites you are
authorized to test.

### 4. Security-first development

```bash
map plan --profile api,security-first     # Express API with a Dockerfile
```

The profiles add conventions (never commit secrets, explain security impact of
changes, ask before changing systems outside the repository) and the
`security/prompt-injection-defense` and `security/least-privilege-tool-access`
patterns. MAP reports that the default source has no API-security or container
hardening skill rather than inventing one; add a source that has them. Skills and
instructions guide the agent but enforce nothing: run secret scanning, dependency
audits, and `map skills audit` in CI or Git hooks if they must always happen.

### 5. A team using Claude Code and Codex

```bash
map init --yes --agents claude,codex --skills design-guardrails --allow-scripts
```

Both agents get the same project knowledge: everything in `.map/` compiles into
`CLAUDE.md` and `AGENTS.md`. The skill is installed into both `.claude/skills/` and
`.agents/skills/` because the two agents read different directories (Cursor and
Copilot can share `.claude/skills`, so MAP writes one copy for them). What stays
agent-specific: file formats, skill directories, and agent settings MAP does not
manage. If the team already has a hand-written `AGENTS.md`, MAP keeps it and reports
a conflict instead of overwriting it.

### 6. An AI application

```bash
map plan --profile ai-app        # requirements.txt with openai, chromadb, langchain
```

The AI-architecture scan finds LLM usage, vector search, and RAG in the dependency
list and recommends patterns: prompt-injection defense (high priority, because
retrieved text flows into prompts), groundedness evaluation, a golden dataset, LLM
as judge, a semantic cache, and tracing. Patterns are architecture guidance with
trade-offs and acceptance criteria (`map show <id>`, `map add <id>` for published
ones); skills are agent instructions. MAP keeps the two separate.

## Project structure

| Path | Contents |
|---|---|
| [`.map/`](.map/) | The published resources, taxonomy, and decisions. The source of truth. |
| [`packages/core`](packages/core/) | Resource model, validation, search, trust, and installation. |
| [`packages/cli`](packages/cli/) | The `map` command. |
| [`packages/mcp`](packages/mcp/) | Read-only MCP server. |
| [`packages/registry`](packages/registry/), [`packages/score`](packages/score/) | Published data contracts. |
| [`apps/registry`](apps/registry/) | Registry website and API. |
| [`apps/website`](apps/website/) | Earlier static pattern browser, in use until the registry is deployed. |
| [`library/`](library/) | JSON Schemas and their guides, templates, roadmap, registry build. |
| [`docs/`](docs/) | Documentation, also served by the registry at `/docs`. |

## Development

Requirements: Node.js 22.18 or newer and pnpm (or `corepack`).

```bash
pnpm install
```

```bash
pnpm build && pnpm lint && pnpm typecheck && pnpm test
```

Tests run offline. Build once before you run the registry, the MCP server, or the tests,
because packages use each other's build output. Edit `.map/` rather than the generated
`CLAUDE.md` and `AGENTS.md`, and run `map sync` afterwards. See the
[contribution guide](CONTRIBUTING.md) and the [architecture](docs/architecture.md).

## Limitations and roadmap

The registry website is not deployed yet, no resource is verified yet, and the packages on
npm are older than this repository. The full list is in [docs/roadmap.md](docs/roadmap.md).

## License

Code (`packages/`, `apps/`, `scripts/`, reference implementations, examples) is
[MIT](LICENSE). Patterns and documentation are
[CC BY 4.0](LICENSE-CONTENT). The MAP name and logo are not licensed; see
[LICENSING.md](LICENSING.md). Skills installed from external sources keep
their own licenses.
