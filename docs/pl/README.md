# Wprowadzenie

MAP (Missing AI Patterns) to otwarty zbiór gotowych zasobów dla narzędzi AI oraz programy,
które pozwalają je znaleźć, sprawdzić, zainstalować i udostępnić.

**Zasób** to katalog albo plik Markdown z kilkoma metadanymi. Jest dziewięć typów:
umiejętności, wzorce, procesy, wiedza, narzędzia, zasady, ewaluacje, specyfikacje
i implementacje referencyjne. Wszystkie mają [jeden format](resources.md).

| Część | Co robi |
|---|---|
| [`.map/`](map-directory.md) | Przechowuje zasoby i wiedzę jednego projektu. To źródło prawdy. |
| [`map` CLI](../cli.md) | Instaluje, sprawdza i aktualizuje zasoby oraz zapisuje pliki z instrukcjami dla agentów. |
| Rejestr | Strona i [API](registry/api.md) do wyszukiwania i publikowania zasobów. |
| [Serwer MCP](integrations/mcp.md) | Pozwala klientowi AI wyszukiwać i czytać zasoby. Tylko do odczytu. |

## Od czego zacząć

- [Zainstaluj CLI i przygotuj projekt](getting-started.md)
- [Opublikuj zasób](registry/publishing.md)
- [Sprawdź, co znaczy „zweryfikowane”](trust/verification.md)

## Materiały źródłowe

Te materiały są po angielsku.

- [Schematy JSON i przewodniki](../../library/docs/schemas/README.md)
- [Przewodnik po bibliotece wzorców](../../library/README.md)
- [Decyzje architektoniczne](../../.map/decisions/README.md)
