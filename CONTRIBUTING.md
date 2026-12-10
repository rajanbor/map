# Contributing to MAP

First off — **thank you.** MAP (Missing AI Patterns) is a community knowledge base,
and it only becomes the definitive reference for AI Engineering if people like you
contribute patterns, diagrams, benchmarks, fixes, and reference implementations.

This document describes **how** to contribute. It is intentionally strict about
process so that a catalog of hundreds of patterns stays coherent, reviewable, and
maintainable. Please read it before opening your first pull request.

By participating, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md).

**Licensing of contributions:** by contributing you agree that your work is released
under the project's licenses — **code under [MIT](LICENSE), content (patterns/docs)
under [CC BY 4.0](LICENSE-CONTENT)** (inbound = outbound). You keep copyright to your
contributions; content is credited via attribution. See [LICENSING.md](LICENSING.md).

---

## TL;DR — the contribution flow

> **Issue → Branch → Commits → Pull Request → `main`**

```
1. Open (or claim) an ISSUE describing the change.
2. Wait for a maintainer to assign / approve it (for new patterns).
3. Create a TYPED BRANCH off `main` ── e.g. pattern/retrieval-reranking
4. Make focused COMMITS using Conventional Commits, referencing the issue.
5. Open a PULL REQUEST targeting `main`.
6. Address review feedback; a maintainer merges.
7. The website updates automatically from `main`.
```

**No orphan PRs.** Every pull request must link to an issue. This keeps discussion,
decisions, and history in one place.

---

## Branching model

`main` is the only long-lived branch, and it is always deployable. The website is built
from it, so merging a pull request publishes the change.

**Create your branch from `main`, and open the pull request against `main`.** Direct pushes
to `main` are not allowed.

### Branch naming

Branches **must** be prefixed with a type, followed by a short kebab-case slug that
usually includes the category and pattern:

| Prefix | Use for | Example |
|--------|---------|---------|
| `pattern/` | Adding a brand-new pattern article | `pattern/retrieval-reranking` |
| `feature/` | New non-pattern capability (tooling, website, template) | `feature/website-search` |
| `fix/` | Correcting an error in content or code | `fix/memory-summary-typo` |
| `docs/` | Project-level docs (README, guides, glossary) | `docs/clarify-philosophy` |
| `refactor/` | Restructuring without changing meaning | `refactor/reference-python-layout` |
| `chore/` | Housekeeping, config, dependencies | `chore/bump-deps` |
| `ci/` | CI/CD workflows and pipelines | `ci/add-cli-workflow` |

> Include the issue number in the branch when helpful: `pattern/retrieval-reranking-42`.

---

## Commit conventions

MAP uses [**Conventional Commits**](https://www.conventionalcommits.org/). This keeps
history readable and lets us automate changelogs.

```
<type>(<scope>): <short summary>

<optional body — the "why", not the "what">

Refs #<issue-number>
```

**Types:** `feat`, `fix`, `docs`, `refactor`, `chore`, `test`, `style`, `perf`.

**Scope** is usually the category or area, e.g. `retrieval`, `memory`, `template`, `ci`.

Examples:

```
docs(retrieval): add Reranking pattern

Documents cross-encoder reranking with when-to-use guidance,
trade-offs, and a tiny reference implementation.

Refs #42
```

```
fix(memory): correct token math in Summary Memory example

Refs #57
```

Every commit **should reference its issue** with `Refs #N` (or `Closes #N` on the
commit/PR that completes it).

---

## Ways to contribute

### 1. Add a new pattern (the main event)

1. **Find or open an issue** using the **"New Pattern"** issue template. Check the
   [Roadmap](library/ROADMAP.md) and existing issues first to avoid duplicates.
2. **Wait to be assigned.** A maintainer confirms the pattern fits MAP's scope and
   the correct category, so you don't invest effort in something that won't merge.
3. **Copy the template.** Duplicate
   [`PATTERN_TEMPLATE.md`](library/templates/PATTERN_TEMPLATE.md)
   into the right category folder:

   ```
   .map/patterns/<category>/<pattern-slug>/README.md
   ```

   Use a kebab-case slug, e.g. `.map/patterns/retrieval/reranking/README.md`.
   Put diagrams and assets in an `assets/` subfolder next to the article.
4. **Fill in every required section.** See
   [docs/pattern-anatomy.md](library/docs/pattern-anatomy.md) for what each section means and
   [docs/style-guide.md](library/docs/style-guide.md) for tone and formatting.
5. **Keep it framework-agnostic.** The pattern must make sense without any specific
   library. Reference implementations may use libraries, but the article explains the
   architecture.
6. **Open a PR into `main`** and link the issue.

### 2. Improve an existing pattern

Use the **"Pattern Improvement"** issue template — clarifications, better diagrams,
added production variants, benchmarks, or corrections. Branch with `fix/` or `docs/`.

### 3. Add a reference implementation

Small, readable, framework-agnostic code under
[`.map/references/`](.map/references/README.md), in a directory named after the pattern and the
language, such as `chunking-python`. See the [Python](library/docs/reference-python.md) and
[TypeScript](library/docs/reference-typescript.md) conventions.

### 4. Non-pattern contributions

Tooling, the website, CI, the glossary, translations — all welcome. Use `feature/`,
`chore/`, or `docs/` branches and the matching issue template.

---

### 5. Add a skill from GitHub

Add its address to `.map/links/`. See
[Add a skill by link](docs/registry/publishing.md#add-a-skill-by-link) for the steps and for
what belongs in MAP.

Maintainers: review the skill's own files, not only the link. Then pin it and commit
`.map/links.lock.json`:

```bash
GITHUB_TOKEN=$(gh auth token) pnpm links --new
```

`pnpm links` without `--new` also looks for new versions of every skill. Read the changes in
the author's repository before you merge them.

### 6. Translate the website

English is the main language, and Polish is the second one. Anything without a translation is
shown in English.

| What | Where |
|---|---|
| Interface texts | `apps/registry/src/locales/pl.ts`. A test fails when one is missing. |
| Page titles, categories, resource descriptions | `docs/pl/index.json` |
| Documentation pages | `docs/pl/` |

When an English page changes, its translation shows a notice. Revise it, then mark the
translations as current:

```bash
node apps/registry/scripts/translations.ts --update
```

## Quality bar (Definition of Done)

A pattern PR is ready to merge when:

- [ ] It links to an approved issue.
- [ ] It follows the [pattern template](library/templates/PATTERN_TEMPLATE.md) — all required sections present.
- [ ] It is **framework-agnostic**; decisions and trade-offs are explicit.
- [ ] **When to use** and **When NOT to use** are concrete and honest.
- [ ] It has at least one **architecture diagram** (Mermaid or an image in `assets/`).
- [ ] Any reference implementation is minimal, readable, and runs.
- [ ] Links to **Related Patterns** and **References** are included.
- [ ] Prose follows the [style guide](library/docs/style-guide.md); links are valid.
- [ ] Commits follow Conventional Commits and target `main`.

---

## Pull request process

1. Push your branch and open a PR **into `main`**.
2. Fill out the PR template completely, including `Closes #<issue>`.
3. Automated checks must pass.
4. At least one maintainer reviews. Address feedback with additional commits
   (don't force-push over review history unless asked).
5. A maintainer merges. The website then updates by itself.

---

## Release process

The website follows `main`. The CLI reads the registry from the latest GitHub release, so a
release makes new resources available to it.

1. Raise the [`VERSION`](library/VERSION) file in a pull request to `main`.
2. After the merge, a maintainer runs the
   [release workflow](.github/workflows/release-patterns.yml) from the Actions tab.
3. The workflow creates the `vX.Y.Z` tag and the GitHub release. If the tag already exists,
   nothing happens.

### Release policy: ship functionality, not meta

A release must deliver **user-facing value** — a new pattern, a working CLI command or
capability, a meaningful docs improvement. Do **not** cut a release that only contains
project-internal churn (CI tweaks, refactors, governance, formatting). Batch that kind
of change and let it ride along with the next functional release.

Rule of thumb: if a reader or a CLI user wouldn't notice the difference, it's not a
release on its own. Bump `VERSION` and tag only when the release earns it.

---

## Local setup

MAP is primarily Markdown, so getting started is light:

```bash
# 1. Fork the repo on GitHub, then clone your fork
git clone https://github.com/<you>/map.git
cd map

# 2. Track the upstream and base your work on main
git remote add upstream https://github.com/<org>/map.git
git fetch upstream
git switch -c pattern/<category>-<slug> upstream/main

# 3. Work, commit (Conventional Commits), push to your fork
git push -u origin pattern/<category>-<slug>

# 4. Open a PR from your branch into upstream `main`
```

Keep your branch up to date by rebasing onto the latest `main`.

---

## Getting help

- **Questions & ideas:** open a [GitHub Discussion](../../discussions).
- **Not sure a pattern belongs?** Open a "New Pattern" issue and ask — that's what it's for.
- **Found a mistake?** Open a "Pattern Improvement" or "Bug" issue.

We review every contribution with care and appreciation. Welcome to MAP.
