# Obsługiwani agenci programistyczni

MAP przygotowuje konfigurację dla agentów, ale ich nie zastępuje. Każdy agent dostaje plik
z instrukcjami, który sam czyta, oraz katalog umiejętności projektu, jeśli obsługuje Agent
Skills.

| Agent | Po czym jest wykrywany | Instrukcje z `map sync` | Katalog umiejętności |
|---|---|---|---|
| Claude Code (`claude`) | `CLAUDE.md`, `.claude/` | `CLAUDE.md` | `.claude/skills` |
| OpenAI Codex (`codex`) | `.codex/`; `AGENTS.md` i `.agents/skills` jako prawdopodobne | `AGENTS.md` | `.agents/skills` |
| Cursor (`cursor`) | `.cursor/`, `.cursorrules` | `.cursor/rules/map.mdc` (reguła zawsze włączona) | `.cursor/skills`; czyta też `.claude/skills` |
| GitHub Copilot (`copilot`) | `.github/copilot-instructions.md`, `.github/instructions/`; `.github/skills` jako prawdopodobne | `.github/copilot-instructions.md` | `.github/skills`; czyta też `.claude/skills` |
| Gemini CLI (`gemini`) | `GEMINI.md`, `.gemini/` | `GEMINI.md` | `.gemini/skills` (eksperymentalne w Gemini CLI, może wymagać włączenia) |

Ścieżki katalogów pochodzą z dokumentacji producentów z listopada 2026 (dokumentacja
umiejętności Claude Code, [Codex](https://developers.openai.com/codex/skills),
[Cursor](https://cursor.com/docs/context/skills),
[GitHub Copilot](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills),
[Gemini CLI](https://geminicli.com/docs/cli/skills/)). Te produkty szybko się zmieniają.
Wszystkie definicje są w jednej tabeli w
[`src/agents/agents.ts`](../../packages/cli/src/agents/agents.ts).

## Co jest wspólne, a co zależy od agenta

- **Wspólne:** wszystko w `.map/`, czyli notatki o architekturze, decyzje, profile, prompty
  i wskazówki dla agentów, trafia do każdego pliku z instrukcjami. Zainstalowane umiejętności
  mają ten sam format `SKILL.md` dla każdego agenta.
- **Zależne od agenta:** format pliku z instrukcjami (nagłówek MDC w Cursorze), miejsce
  umiejętności i sposób, w jaki agent decyduje o ich wczytaniu. Pole `targets: [claude]`
  w dokumencie ogranicza go do wybranych agentów.
- **Poza zakresem:** ustawienia agenta, takie jak uprawnienia, modele, serwery MCP i hooki.
  MAP nie zapisuje `.claude/settings.json` ani podobnych plików.

## Wybór agentów

`map init` i `map plan` biorą agentów kolejno z: `--agents claude,codex`, listy `agents`
w `map.config.json`, agentów wykrytych w projekcie, a gdy nic nie wykryto, wybierają Claude
Code i Codex (`AGENTS.md` czyta kilka narzędzi).

## Własność generowanych plików

Generowane pliki zaczynają się od nagłówka z `map-sha256:`, czyli skrótem pliku. `map sync`
odtwarza pliki, które do niego należą, i nie rusza:

- pliku bez nagłówka, czyli napisanego przez Ciebie. Przenieś jego treść do `.map/`
  i uruchom `map sync --force`, które zachowa kopię `*.map-backup-*`;
- wygenerowanego pliku zmienionego ręcznie, gdy skrót się nie zgadza.

`map sync --check` niczego nie zapisuje i kończy się kodem 1, gdy jakiegoś pliku brakuje,
jest nieaktualny lub w konflikcie. Nadaje się do CI.

## Rozmiar kontekstu

Generowane pliki zawierają notatki projektu z `.map/` oraz krótką listę zasobów ze ścieżkami.
Zasoby i umiejętności nigdy nie są wklejane. Agenci sami znajdują umiejętności w swoim
katalogu i wczytują pełny `SKILL.md` tylko wtedy, gdy jest potrzebny. `map optimize` pokazuje,
ile kontekstu zajmuje `.map/`.
