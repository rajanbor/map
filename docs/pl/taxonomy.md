# Taksonomia v1

[`.map/taxonomy.yaml`](../../.map/taxonomy.yaml) definiuje kategorie tematyczne i synonimy
dla wyszukiwarki. Kategoria mówi, czego dotyczy zasób. Jest niezależna od typu zasobu.

Kontrakt dla maszyn: [`taxonomy.schema.json`](../../library/schemas/taxonomy.schema.json).

| Pole | Wymagane | Znaczenie |
|---|---|---|
| `categories[].id` | tak | Ścieżka, na przykład `engineering/frontend`. Kategoria nadrzędna musi istnieć. |
| `categories[].name` | tak | Wyświetlana nazwa. |
| `categories[].aliases` | nie | Inne nazwy przyjmowane w manifestach, filtrach i wyszukiwaniu. |
| `categories[].patternCategory` | nie | Pierwszy człon identyfikatorów wzorców, które tu należą. |
| `categories[].replacedBy` | nie | Wycofuje kategorię. Jej zasoby pojawiają się w nowej. |
| `synonyms[].terms` | nie | Zwroty, które wyszukiwarka traktuje jako równe. |

## Przykład

```yaml
version: 1
categories:
  - id: ai
    name: Artificial Intelligence
  - id: ai/retrieval
    name: Retrieval
    aliases: [rag]
```

## Zmiana kategorii

Aby dodać kategorię, dodaj wpis. Aby zmienić nazwę lub połączyć kategorie, zostaw stary wpis
i ustaw `replacedBy`. Nie usuwaj identyfikatora używanego przez opublikowaną wersję, bo
wydań nie można edytować. Program odrzuca też powtórzone identyfikatory, brak kategorii
nadrzędnej i wspólne aliasy.

## Zgodność

Nowość w tym wydaniu. Zastępuje listę kategorii zapisaną na stałe w kodzie budującym rejestr.
