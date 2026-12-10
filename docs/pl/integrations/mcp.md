# Serwer MCP

`@missing-ai-patterns/mcp` daje klientowi AI odczyt zasobów przez
[Model Context Protocol](https://modelcontextprotocol.io). Jest eksperymentalny i nie ma go
jeszcze w npm, więc zbuduj go z tego repozytorium:

```bash
pnpm install && pnpm build
```

Potem dodaj go do klienta. Argument to projekt, który serwer może czytać.

```json
{
  "mcpServers": {
    "map": { "command": "node", "args": ["/path/to/map/packages/mcp/dist/map-mcp.js", "/path/to/project"] }
  }
}
```

| Narzędzie | Do czego służy |
|---|---|
| `search_resources` | Wyszukiwanie według tekstu, typu, kategorii lub weryfikacji |
| `get_resource` | Metadane, wersje i status zaufania |
| `read_resource` | Jeden plik zasobu |
| `get_verification` | Status zaufania i podpisany zapis |
| `list_installed` | Zasoby z pliku `map.lock` projektu |
| `recommend_patterns` | Wzorce pasujące do wykrytego projektu |
| `validate_workspace` | Problemy w `.map/` projektu |

Każde narzędzie tylko czyta. Nie ma narzędzia do instalacji, publikacji, głosowania ani
zmiany plików. Użyj do tego CLI, aby człowiek zachował kontrolę.

Treść zasobu jest zwracana z informacją, że to niezaufany materiał źródłowy.

Serwer używa rejestru zapisanego przez CLI. Odświeżysz go przez `map update`. Zmienne
`MAP_REGISTRY`, `MAP_REGISTRY_API`, `MAP_TRUSTED_KEYS` i `MAP_OFFLINE` działają tak samo jak
w CLI.
