<!--
  Thanks for contributing to MAP!
  Every PR should link to an issue. See CONTRIBUTING.md.
-->

## Summary

<!-- What does this PR do, in one or two sentences? -->

## Linked issue

Closes #<!-- issue number -->

## Type of change

- [ ] New or changed resource in `.map/`
- [ ] Bug fix
- [ ] Feature / tooling
- [ ] Docs
- [ ] Refactor / chore

## Checklist

- [ ] The PR targets the branch described in [CONTRIBUTING.md](../CONTRIBUTING.md).
- [ ] Commits follow Conventional Commits and reference the issue.
- [ ] `corepack pnpm lint && corepack pnpm typecheck && corepack pnpm test` pass.
- [ ] Registry and schema checks pass (`node library/scripts/build-registry.ts --check`, `node library/scripts/validate-schemas.ts`).
- [ ] Generated files are current (`pnpm content`). Optional if you work on the GitHub website.

### For resources

- [ ] The description, version, license, category, and `updated` date are filled in. See [Publishing](../docs/registry/publishing.md).
- [ ] A changed resource has a higher version.
- [ ] I may publish this content under the stated license.

### For pattern PRs

- [ ] Uses the [pattern template](../library/templates/PATTERN_TEMPLATE.md) with all required sections.
- [ ] Content is framework-agnostic; trade-offs are explicit.
- [ ] **When to use** and **When not to use** are concrete.
- [ ] Related patterns and references are linked.

## Notes for reviewers
