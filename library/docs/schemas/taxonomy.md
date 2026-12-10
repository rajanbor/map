# Taxonomy v1

[`.map/taxonomy.yaml`](../../../.map/taxonomy.yaml) defines subject categories and search
synonyms. A category says what a resource is about. It is separate from the resource type.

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
be edited. The loader also rejects duplicate ids, missing parents, and shared aliases.

## Compatibility

New in this release. It replaces the category list that was fixed in the registry builder.
