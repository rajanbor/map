# Taxonomy v1

[`.map/taxonomy.yaml`](../../../.map/taxonomy.yaml) defines subject categories and search
synonyms. A category says what a resource is about. It is separate from the resource type.

## Main categories

Every main category has its own color on the website. Its subcategories use the same color.
The main category has a light background, and a subcategory a stronger one.

| Category | Color | What belongs here |
|---|---|---|
| `engineering` | Blue | Building software: frontend, backend, mobile, desktop, systems, architecture, and testing |
| `ai` | Violet | Building with AI models: retrieval, memory, agents, context, evaluation, tools, and their security |
| `security` | Red | Protecting applications, infrastructure, accounts, and the way software is made |
| `infrastructure` | Teal | Where software runs: networks, cloud, containers, operating systems, and virtualization |
| `data` | Green | Storing, moving, and analyzing data |
| `automation` | Orange | Work that runs without a person: workflows, CI/CD, and integrations |
| `research` | Olive | Finding, checking, and comparing information |
| `design` | Pink | Interfaces, visual style, and design systems |
| `business` | Gold | Marketing, sales, product, and company work |
| `documentation` | Gray | Writing and files: docs, articles, PDF, and Office documents |

Choose the most exact subcategory. Use the main category only when no subcategory fits. For
a resource about securing an AI system, use `ai/security`. For using AI to secure other
software, use `security`.

## Fields

Machine contract: [`taxonomy.schema.json`](../../schemas/taxonomy.schema.json).

| Field | Required | Meaning |
|---|---|---|
| `categories[].id` | yes | Path such as `engineering/frontend`. The parent must exist. |
| `categories[].name` | yes | Display name. |
| `categories[].aliases` | no | Other names accepted in manifests, filters, and search. |
| `categories[].patternCategory` | no | First segment of the pattern ids that belong here. |
| `categories[].replacedBy` | no | Retires the category. Resources that use it appear under the new one. |
| `synonyms[].terms` | no | Phrases that search treats as equal. |

## Example

```yaml
version: 1
categories:
  - id: ai
    name: Artificial Intelligence
  - id: ai/retrieval
    name: Retrieval
    aliases: [rag]
```

## Changing categories

Add a category by adding an entry. To rename or merge one, keep the old entry and set
`replacedBy`. Do not delete an id that a published version uses, because releases cannot
be edited. A new main category also needs a color in `apps/registry/public/style.css` and a row
in the table above. The loader also rejects duplicate ids, missing parents, and shared aliases.

## Compatibility

New in this release. It replaces the category list that was fixed in the registry builder.
