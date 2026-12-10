# MAP schemas

MAP schemas are contracts, not a replacement for documentation. Each schema is
published with a guide, examples, invalid fixtures, and an offline CI check.

| Contract | Machine-readable | Human-readable |
|---|---|---|
| Typed `.map/` document frontmatter | [`document.schema.json`](../../schemas/document.schema.json) | [Document envelope](document.md) |
| `.map/map.config.json` | [`project.schema.json`](../../schemas/project.schema.json) | [Project manifest](project.md) |
| Architecture decision record | [`decision.schema.json`](../../schemas/decision.schema.json) | [Decision records](decision.md) |
| Pattern and anti-pattern metadata | [`pattern.schema.json`](../../schemas/pattern.schema.json) | [Pattern Schema v1](pattern.md) |
| Static scan result | [`scan-result.schema.json`](../../schemas/scan-result.schema.json) | [Scan result v1](scan-result.md) |
| Pattern suggestions | [`recommendation-result.schema.json`](../../schemas/recommendation-result.schema.json) | [Recommendation result v1](recommendation-result.md) |
| Project profile (`map detect --json`) | [`project-profile.schema.json`](../../schemas/project-profile.schema.json) | [Project profile v1](project-profile.md) |
| Configuration plan (`map plan --json`) | [`plan.schema.json`](../../schemas/plan.schema.json) | [Plan v1](plan.md) |
| `.map/skills.lock.json` | [`skills-lock.schema.json`](../../schemas/skills-lock.schema.json) | [Skills lockfile v1](skills-lock.md) |
| Resource manifest (`map.yaml`, frontmatter) | [`resource.schema.json`](../../schemas/resource.schema.json) | [Resource manifest v1](resource.md) |
| `.map/taxonomy.yaml` | [`taxonomy.schema.json`](../../schemas/taxonomy.schema.json) | [Taxonomy v1](taxonomy.md) |
| `.map/links/*.yaml` | [`link.schema.json`](../../schemas/link.schema.json) | [Link file v1](link.md) |
| Verification record | [`verification-record.schema.json`](../../schemas/verification-record.schema.json) | [Verification record v1](verification-record.md) |
| `.map/map.lock` | [`map-lock.schema.json`](../../schemas/map-lock.schema.json) | [Resource lockfile v1](map-lock.md) |

Schemas use JSON Schema draft 2020-12. Stable fields are strict; experiments use an
`x-` prefix. A schema change that alters accepted meaning requires compatibility and
migration notes.
