# Katalog .map

`.map/` przechowuje zasoby AI i wiedzę projektu jako zwykłe pliki w Git. Tworzy go
`map init`. Korzystają z niego CLI, rejestr i generowane pliki agentów.

| Ścieżka | Zawartość |
|---|---|
| `map.config.json` | Konfiguracja projektu. [Opis](../../library/docs/schemas/project.md) |
| `map.lock` | Zasoby zainstalowane z rejestru: dokładna wersja, skrót i pliki. Dodaj do repozytorium. |
| `skills.lock.json` | Umiejętności zainstalowane w katalogach agentów. Dodaj do repozytorium. |
| `skills/`, `patterns/`, `workflows/`, `knowledge/`, `tools/`, `policies/`, `evals/`, `specifications/`, `references/` | Zasoby według typu. Katalog istnieje tylko wtedy, gdy jest potrzebny. |
| `links/`, `links.lock.json` | Tylko w projekcie rejestru: [umiejętności, które zostają w repozytorium autora](../../library/docs/schemas/link.md). |
| `agents/`, `architecture/`, `decisions/`, `prompts/`, `profiles/` | Notatki projektu, z których powstają pliki agentów. |
| `reports/`, `cache/` | Generowane. Nie trafiają do repozytorium. |

## Dodaj zasób ręcznie

Utwórz plik Markdown albo katalog w katalogu odpowiedniego typu. Nie trzeba go nigdzie
rejestrować.

```bash
map validate
```

`map validate` sprawdza każdy zasób i działa bez internetu.

## Pliki agentów

`map sync` zapisuje `CLAUDE.md`, `AGENTS.md` i podobne pliki na podstawie notatek projektu.
Dodaje krótką listę dostępnych zasobów ze ścieżkami, aby agent mógł otworzyć ten, którego
potrzebuje. Pełna treść zasobów nie jest kopiowana.

## Projekt czy wydawca

Ten sam format ma dwie role. Zwykły projekt używa `.map/` dla siebie. Repozytorium, które
publikuje rejestr, ustawia to w `map.config.json`:

```json
{ "registry": { "role": "publisher" } }
```

Zasoby wydawcy muszą mieć wersję, licencję i kategorię, a jego `.map/` zawiera też
`taxonomy.yaml`.
