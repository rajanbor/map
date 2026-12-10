# Agent Skills w MAP

MAP wyszukuje, poleca, instaluje, przypina, aktualizuje, usuwa i sprawdza
[Agent Skills](https://agentskills.io), czyli katalogi z plikiem `SKILL.md`, które agenci
wczytują w razie potrzeby. MAP zarządza plikami, a agent decyduje, kiedy z nich skorzystać.

## Źródła

Umiejętności pochodzą ze **źródeł** ustawionych w `.map/map.config.json`:

```json
{
  "skills": {
    "sources": [
      { "id": "rajanbor", "type": "git", "url": "https://github.com/rajanbor/skills.git", "ref": "main" },
      { "id": "team", "type": "local", "path": "../team-skills" }
    ]
  }
}
```

Bez sekcji `skills` MAP używa jednego domyślnego źródła,
[`rajanbor/skills`](https://github.com/rajanbor/skills). Działa każde repozytorium Git
i każdy lokalny katalog, który zawiera `<dowolna-ścieżka>/<nazwa>/SKILL.md`. Katalogi
zaczynające się od `_` lub `.` są pomijane.

- Źródła **git** są pobierane do `~/.map/cache/skills/<id>/` (miejsce zmienisz przez
  `MAP_HOME`). `list`, `search`, `info` i `suggest` używają zapisanej wersji, a `--refresh`
  i `map skills update` pobierają ją ponownie. Gdy pobieranie się nie uda, MAP używa
  zapisanej kopii i o tym informuje. Z `MAP_OFFLINE=1` MAP nigdy nie łączy się z siecią.
- Źródła **local** są czytane bezpośrednio. Ich wersją jest skrót treści, więc nie da się
  ich później pobrać ponownie. `map skills install` tylko je sprawdza.

Umiejętności z rejestru MAP zapisuje w `.map/skills/` komenda `map add`. Ten katalog jest
dostępny jako źródło `workspace`, więc możesz przenieść taką umiejętność do katalogów
agentów przez `map skills add <nazwa> --source workspace`.

## Komendy

| Komenda | Co robi |
|---|---|
| `map skills list` | Lista umiejętności ze wszystkich źródeł, z wersją i stanem instalacji. |
| `map skills search <zapytanie>` | Szuka w nazwie, kategorii i opisie. |
| `map skills info <nazwa>` | Metadane, lista plików, integralność i podsumowanie kontroli. |
| `map skills suggest [ścieżka]` | Rekomendacje z uzasadnieniem. Niczego nie instaluje. |
| `map skills add <nazwa...>` | Sprawdza, instaluje dla agentów projektu i przypina wersję. |
| `map skills install` | Instaluje dokładnie to, co zapisano w `.map/skills.lock.json`. |
| `map skills update [nazwa...]` | Przechodzi na najnowszą wersję źródła. |
| `map skills remove <nazwa...>` | Usuwa pliki zainstalowane przez MAP. Twoje pliki zostają. |
| `map skills audit [nazwa...]` | Bez nazw: porównuje zainstalowane umiejętności z zapisem i skanuje je ponownie. Z nazwami: sprawdza je przed instalacją. |

Każda komenda przyjmuje `--json`, a `add`, `update` i `remove` także `--dry-run`. Gdy nazwa
występuje w kilku źródłach, podaj `--source <id>`.

## Miejsce instalacji

MAP instaluje raz na katalog umiejętności i tylko w katalogach czytanych przez wybranych
agentów (zobacz [agentów](agents.md)). Na przykład Claude Code, Cursor i Copilot czytają
`.claude/skills`, więc dla tych trzech powstaje jedna kopia. Agenci pochodzą z `--agents`,
potem z `agents` w `map.config.json`, potem z wykrywania, a na końcu jest to Claude Code.

Obsługiwana jest tylko instalacja w projekcie. MAP nie zapisuje niczego w `~/.claude` ani
w innych miejscach katalogu domowego.

## Plik blokady

`.map/skills.lock.json` przypina każdą umiejętność do commita i skrótu treści oraz wymienia
wszystkie zapisane pliki. Dodaj go do repozytorium. Zobacz
[opis formatu](../../library/docs/schemas/skills-lock.md).

## Model bezpieczeństwa

Umiejętności to niezaufane dane: agent wykonuje ich instrukcje i może uruchomić ich skrypty.
Zabezpieczenia MAP:

- **Nic nie jest uruchamiane.** MAP nigdy nie uruchamia skryptów umiejętności, kodu projektu
  ani hooków Git. Treść z Git jest czytana przez `git ls-tree` i `git cat-file`, bez
  tworzenia plików roboczych, więc linki symboliczne i filtry nie mogą zadziałać.
- **Kontrola struktury (wymuszana).** Linki symboliczne, submoduły, pliki specjalne, ścieżki
  z `..` lub bezwzględne oraz zbyt duże pliki blokują instalację.
- **Kontrola treści (heurystyczna).** Skan oznacza instalatory przekazywane do powłoki,
  zakodowane polecenia, niszczące komendy, dostęp do haseł i sekretów, trwałe zmiany
  w systemie, podnoszenie uprawnień, ukryte znaki Unicode, zwroty prompt injection i szerokie
  `allowed-tools`. Fragmenty wyglądające na sekrety są zasłaniane.
- **Zgody.** Umiejętności ze skryptami wymagają `--allow-scripts`, a te z poważnymi
  ostrzeżeniami `--allow-risky`. `--yes` nie daje żadnej z tych zgód. Bez zgody na skrypty
  pliki są instalowane bez prawa do uruchamiania.
- **Bez cichego nadpisywania.** Katalog, którego MAP nie zainstalował lub który zmieniono po
  instalacji, nigdy nie jest zastępowany ani usuwany. `--force` przenosi go najpierw do
  `*.map-backup-*`.
- **Ograniczony zapis.** Pliki powstają tylko w katalogu projektu i nigdy przez link
  symboliczny. Instalacja jest przygotowywana obok i przenoszona w całości.
- **Powtarzalność.** Instalacje przypinają commity i sprawdzają skróty treści. Źródło, które
  zmieniło się pod tym samym SHA, powoduje błąd `map skills install`.

Czego MAP nie może obiecać: czysty wynik skanu nie dowodzi bezpieczeństwa, a zainstalowana
umiejętność do niczego nie zmusza agenta. Jeśli coś musi być zawsze sprawdzane, wymuś to
w CI albo w hooku Git.

## Rekomendacje

`map skills suggest` (oraz `map plan`) dobiera umiejętności do wykrytych śladów:

| Ślad | Umiejętność (domyślne źródło) |
|---|---|
| Rust (`Cargo.toml`) | `rust-project` |
| Python (`pyproject.toml`, `requirements.txt`, …) | `python-project` |
| WordPress (pliki rdzenia, `wp-content`, nagłówek motywu, pakiety Composer) | `wordpress-security-audit`, `wordpress-tailwind-theme` |
| Interfejs WWW (Next.js, React, Vue, Angular, Tailwind CSS) | `design-guardrails` |

Reguły pokazują też **luki**, czyli potrzeby bez pasującej umiejętności, na przykład przegląd
bezpieczeństwa API, utwardzanie kontenerów lub przegląd pull requestów. Luki nie mają
identyfikatora do instalacji. Profile (`--profile`) dodają do listy swoje umiejętności.
Rekomendacja pojawia się tylko wtedy, gdy ustawione źródło naprawdę ma tę umiejętność.
W przeciwnym razie jest oznaczona jako niedostępna.
