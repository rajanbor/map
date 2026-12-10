# Reference Implementations — Layer 3

Tiny, framework-agnostic implementations that demonstrate MAP patterns in code. These
are **teaching aids**, not a library: small, readable, and dependency-light.

## Principles

- **Minimal.** The smallest code that makes the pattern clear.
- **Framework-agnostic.** Prefer the standard library. If a dependency is essential,
  use exactly one and explain why.
- **Runnable.** Each example runs on its own and is labeled clearly if it's pseudocode.
- **Mirrors the catalog.** Layout follows the pattern's category and slug.

## Layout

Each implementation is one directory with a `map.yaml` manifest, a `README.md`, and the
code: `.map/references/<pattern>-<language>/`. The manifest's `related` field names the
pattern it implements.

## Language guides

- [Python](../../library/docs/reference-python.md)
- [TypeScript](../../library/docs/reference-typescript.md)

## Relationship to patterns

A pattern article contains a *minimal* inline snippet. When a fuller runnable version
adds value, put it here and link from the pattern's **Reference Implementation**
section. For multi-pattern, end-to-end demos, use [`../examples/`](../../library/examples/).
