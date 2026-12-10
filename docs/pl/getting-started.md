# Pierwsze kroki

## 1. Instalacja

Wymagania: Git, Node.js 20 lub nowszy oraz `pnpm` albo `corepack`.

```bash
git clone https://github.com/rajanbor/map.git
cd map
./scripts/install.sh
map --version
```

Instalator buduje CLI i tworzy link `map` w `~/.local/bin` (miejsce zmienisz przez
`MAP_INSTALL_DIR`). Nigdy nie zastępuje obcego programu. Aby zaktualizować MAP później,
uruchom `git pull --ff-only && ./scripts/install.sh`.

## 2. Najpierw sprawdź, co się zmieni

```bash
cd your-project
map detect      # technologie i agenci, z plikiem, który na to wskazuje
map plan        # co map init utworzy, co poleci i czego nie ruszy
```

Obie komendy tylko czytają. `map plan` pokazuje polecane umiejętności i wzorce, pliki do
zapisania, konflikty, których nie rozwiąże za Ciebie, oraz decyzje, które musisz podjąć.

## 3. Przygotuj projekt

```bash
map init
```

W terminalu `map init` pokazuje plan, proponuje pasujące profile, pyta przed zapisem
i pozwala wybrać umiejętności do instalacji. W skryptach i CI użyj:

```bash
map init --yes --profile webapp --agents claude,codex
```

`--yes` stosuje tylko bezpieczne ustawienia: tworzy brakujące pliki i dodaje wpisy do
istniejącej konfiguracji. Nie instaluje umiejętności, chyba że podasz je w `--skills`.

## 4. Dodaj umiejętności

```bash
map skills suggest
map skills info design-guardrails
map skills add design-guardrails --allow-scripts
```

Wersja umiejętności jest zapisana w `.map/skills.lock.json`. Dodaj do repozytorium `.map/`
i katalogi z zainstalowanymi umiejętnościami. Zespół odtworzy te same pliki przez
`map skills install`.

## 5. Utrzymuj instrukcje aktualne

Edytuj pliki Markdown w `.map/`, a potem uruchom:

```bash
map sync           # odtwarza CLAUDE.md, AGENTS.md i pozostałe
map sync --check   # w CI: błąd, gdy wygenerowane pliki są nieaktualne
map doctor         # sprawdza projekt, kompilator, rejestr i umiejętności
```

## Istniejące pliki agentów

Jeśli `CLAUDE.md` lub inny plik docelowy już istnieje i został napisany ręcznie, MAP go
zostawia i zgłasza konflikt. Aby MAP nim zarządzał, przenieś treść do dokumentu w `.map/`
(na przykład `.map/agents/project-rules.md`) i uruchom `map sync --force`. Oryginał
zostanie zapisany jako `CLAUDE.md.map-backup-<czas>`.

Dalej: [umiejętności](skills.md) · [agenci](agents.md) · [architektura](../architecture.md)
