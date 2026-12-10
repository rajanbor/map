# Taksonomia v1

[`.map/taxonomy.yaml`](../../.map/taxonomy.yaml) definiuje kategorie tematyczne i synonimy
dla wyszukiwarki. Kategoria mówi, czego dotyczy zasób. Jest niezależna od typu zasobu.

## Główne kategorie

Każda główna kategoria ma na stronie swój kolor. Jej podkategorie mają ten sam kolor.
Główna kategoria ma jasne, przezroczyste tło, a podkategoria mocniejsze.

| Kategoria | Kolor | Co tu pasuje |
|---|---|---|
| `engineering` | Niebieski | Tworzenie oprogramowania: frontend, backend, aplikacje mobilne i desktopowe, systemy, architektura i testy |
| `ai` | Fioletowy | Budowanie z modelami AI: wyszukiwanie wiedzy, pamięć, agenci, kontekst, ewaluacja, narzędzia i ich bezpieczeństwo |
| `security` | Czerwony | Ochrona aplikacji, infrastruktury, kont i procesu wytwarzania |
| `infrastructure` | Morski | Gdzie działa oprogramowanie: sieci, chmura, kontenery, systemy operacyjne i wirtualizacja |
| `data` | Zielony | Przechowywanie, przetwarzanie i analiza danych |
| `automation` | Pomarańczowy | Praca bez udziału człowieka: procesy, CI/CD i integracje |
| `research` | Oliwkowy | Szukanie, sprawdzanie i porównywanie informacji |
| `design` | Różowy | Interfejsy, styl wizualny i systemy projektowe |
| `business` | Złoty | Marketing, sprzedaż, produkt i praca firmy |
| `documentation` | Szary | Pisanie i pliki: dokumentacja, artykuły, PDF i dokumenty Office |

Wybierz najdokładniejszą podkategorię. Głównej kategorii użyj tylko wtedy, gdy żadna
podkategoria nie pasuje. Zasób o zabezpieczaniu systemu AI należy do `ai/security`, a użycie
AI do zabezpieczania innego oprogramowania do `security`.

## Pola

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
nadrzędnej i wspólne aliasy. Nowa główna kategoria potrzebuje też koloru w
`apps/registry/public/style.css` i wiersza w tabeli powyżej.

## Zgodność

Nowość w tym wydaniu. Zastępuje listę kategorii zapisaną na stałe w kodzie budującym rejestr.
