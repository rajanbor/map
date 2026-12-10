# API

API jest dostępne pod `/v1` na [serwerze rejestru](hosting.md). Czytanie nie wymaga konta.
Odpowiedzi są w formacie JSON.

Udana odpowiedź ma pole `data`, a nieudana `error`:

```json
{ "error": { "code": "invalid_submission", "message": "…", "details": ["…"] } }
```

W programach używaj `code`, bo komunikaty mogą się zmieniać. W ramach `v1` mogą pojawiać się
nowe pola, a istniejące zachowują znaczenie.

## Wyszukiwanie i lista

`GET /v1/search` i `GET /v1/resources` przyjmują te same parametry.

| Parametr | Wartości |
|---|---|
| `q` | Szukany tekst, do 200 znaków |
| `type` | `skill`, `pattern`, `workflow`, `knowledge`, `tool`, `policy`, `evaluation`, `specification`, `reference` |
| `category`, `tag` | Identyfikator lub alias kategorii albo tag |
| `verified` | `1`, aby zobaczyć tylko zweryfikowane zasoby |
| `sort` | `relevance`, `popular`, `newest`, `updated` |
| `lang` | Język opisów i wyszukiwania: `en` (domyślnie) lub `pl` |
| `limit`, `offset` | Do 100 na stronę. Domyślnie 20. |

Odpowiedź zawiera `pagination` (`total`, `limit`, `offset`) oraz `partial`. Zobacz
[Wyszukiwanie i ranking](search.md).

## Odczyt zasobu

Identyfikator zasobu zawiera jego typ, na przykład `skill/code-review`.

| Adres | Zwraca |
|---|---|
| `GET /v1/resources/:id` | Metadane i status zaufania. `?version=` wybiera wersję. |
| `GET /v1/resources/:id/versions` | Wszystkie dostępne wersje, od najnowszej |
| `GET /v1/resources/:id/versions/:version` | Sam plik wydania z treścią, bez pola `data`. Dla umiejętności dodanej przez link: zamiast treści pole `link` z repozytorium, commitem i skrótami plików |
| `GET /v1/resources/:id/verification` | Status zaufania i podpisany zapis, jeśli istnieje |

`GET /registry.json` zwraca cały indeks bez treści plików. Korzysta z niego CLI.

## Zgłoszenie zasobu

Publiczna strona publikuje przez [pull requesty](publishing.md). Ten adres istnieje tylko na
serwerach z `MAP_SUBMISSIONS=1`.

`POST /v1/submissions` z `content-type: application/json`.

```json
{
  "type": "skill",
  "id": "code-review",
  "files": [{ "path": "SKILL.md", "encoding": "utf8", "content": "---\nname: code-review\n…" }],
  "attribution": { "mode": "name", "name": "Ada" },
  "rightsConfirmed": true
}
```

Zamiast `files` możesz wysłać `repository` z adresem GitHub albo pola `name`, `category`,
`description`, `license` i `content`. Odpowiedź zawiera `id`, `state`, `checks` i prywatny
`statusUrl`. Status weryfikacji podany w żądaniu jest odrzucany.

## Głos

`POST /v1/resources/:id/votes` z `{ "voted": true }` lub `{ "voted": false }`. Wymaga
zalogowanej sesji w przeglądarce. Na publicznej stronie głos jest reakcją na GitHubie.

## Zgłoszenie problemu

Tylko z `MAP_SUBMISSIONS=1`: `POST /v1/resources/:id/reports` z polami `reason` (`malicious`,
`copyright`, `impersonation`, `spam`, `broken`, `other`) i `detail`.

## Limity

| Czynność | Limit na klienta |
|---|---|
| Wyszukiwanie | 180 na minutę |
| Odczyt | 300 na minutę |
| Głos | 30 na minutę |
| Zgłoszenie zasobu | 5 na godzinę |
| Zgłoszenie problemu | 10 na godzinę |

Po przekroczeniu limitu API zwraca status 429 i `retry-after` w sekundach.

Moderacja nie ma publicznego API. Moderatorzy używają strony.
