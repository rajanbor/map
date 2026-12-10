# Format zasobu

Aby zasób był poprawny w projekcie, wystarczy opis. Publikacja wymaga jeszcze kilku pól.

## Najmniejszy zasób

`.map/knowledge/naming-rules.md`:

```markdown
---
type: knowledge
description: How this project names files, branches, and database tables.
---
Use kebab-case for files.
```

Identyfikator pochodzi z nazwy pliku, więc jest to `knowledge/naming-rules`.

## Umiejętność

Umiejętność to standardowy [Agent Skill](https://agentskills.io): katalog z plikiem
`SKILL.md`. MAP nie dodaje wymaganych pól. Opcjonalne pola MAP są w `metadata`.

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

## Katalog z manifestem

Użyj `map.yaml`, gdy zasób ma kilka plików albo nie powinien zawierać metadanych w treści.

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

Treść umieść obok, w pliku `README.md`.

## Pola

| Pole | Projekt | Publikacja |
|---|---|---|
| `description` | wymagane | wymagane |
| `type` | z katalogu albo podane | wymagane |
| `version`, `license`, `categories` | opcjonalne | wymagane |
| `name`, `author`, `tags`, `aliases`, `source`, `compatibility`, `dependencies`, `related`, `created`, `updated`, `lifecycle` | opcjonalne | opcjonalne |

Autor nie może ustawić pola `verified` ani podobnych. Walidacja je odrzuca, bo
[weryfikacja](trust/verification.md) wynika tylko z podpisanego zapisu.

Pełna definicja z poprawnymi i błędnymi przykładami jest w
[opisie schematu zasobu](../../library/docs/schemas/resource.md).

## Wersje

Wersje są zgodne z [Semantic Versioning](https://semver.org). Opublikowana wersja nigdy się
nie zmienia. Aby zmienić treść, opublikuj nową wersję. Zależności przyjmują dokładne wersje
oraz zakresy `^1.2.0`, `~1.2.0` i `>=1.2.0`.
