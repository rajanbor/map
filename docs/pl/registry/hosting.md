# Uruchomienie strony

Strona powstaje z tego repozytorium. Zasoby pochodzą z [`.map/`](../../../.map/), a gwiazdki
i głosy z GitHuba, więc nie potrzebuje bazy danych i działa w darmowych planach.

## Lokalnie

W głównym katalogu repozytorium:

```bash
pnpm install && pnpm build
```

```bash
pnpm registry
```

Otwórz `http://localhost:4321`. Po zmianie w `.map/` uruchom serwer ponownie.

Z `MAP_DEV_LOGIN=1` w `apps/registry/.env` i bez GitHub App możesz wypróbować serduszka.
Takie głosy zostają w pliku na Twoim komputerze i nigdy nie trafiają na GitHuba.

## Vercel

1. W Vercelu wybierz **Add New > Project** i zaimportuj repozytorium z GitHuba.
2. Zostaw główny katalog i ustawienia z `vercel.json`, a potem wdróż stronę.

Od tej pory każdy merge do `main` aktualizuje stronę, a każdy pull request dostaje podgląd.
Vercel pyta o zgodę, zanim zbuduje pull request z forka. Błędna treść zatrzymuje budowanie,
a poprzednia wersja zostaje online.

Wszystko działa bez zmiennych, oprócz głosowania na samej stronie. Dopóki logowanie nie jest
ustawione, przycisk głosu otwiera wątek zasobu na GitHubie.

| Zmienna | Do czego służy |
|---|---|
| `MAP_BASE_URL` | Własna domena, na przykład `https://map.example`. Tylko dla środowiska Production. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Logowanie do głosowania, z opisanej niżej aplikacji GitHub App. Tylko dla środowiska Production. |
| `GITHUB_TOKEN` | Zalecany. Token z publicznym odczytem i bez innych uprawnień. Bez niego GitHub pozwala na 60 zapytań na godzinę z adresu, który Vercel dzieli z innymi projektami, więc gwiazdki i głosy mogą czasem zniknąć. |

Po zmianie zmiennej wdróż stronę ponownie.

## Głosy

Każdy zasób ma jeden zamknięty issue z etykietą `votes`, a głos to reakcja 👍 pod nim. Issue
tworzy po merge [workflow vote-threads](../../../.github/workflows/vote-threads.yml). Nie
blokuj rozmów w tych issue, bo GitHub przestanie wtedy przyjmować reakcje. Strona odświeża
gwiazdki i głosy mniej więcej co pięć minut.

Aby można było głosować na stronie, utwórz aplikację GitHub App:

1. Na GitHubie otwórz **Settings > Developer settings > GitHub Apps > New GitHub App**.
2. Jako homepage podaj adres strony, a jako callback URL
   `https://<twoja domena>/auth/github/callback`. Wyłącz webhook.
3. W **Repository permissions** ustaw **Issues** na **Read and write**. Nie dodawaj nic
   więcej.
4. W **Where can this GitHub App be installed** wybierz **Any account**. Inaczej zalogujesz
   się tylko Ty.
5. Utwórz aplikację, wygeneruj client secret i ustaw obie zmienne w Vercelu.
6. Wybierz **Install App** i zainstaluj ją tylko w tym repozytorium.

Aplikacja działa tylko tam, gdzie jest zainstalowana, więc sesja odwiedzającego nie może nic
zrobić poza tym repozytorium. Sesja to zaszyfrowane ciasteczko ważne najwyżej osiem godzin.

## Zbuduj wersję dla Vercela lokalnie

```bash
pnpm --filter @missing-ai-patterns/registry-server build:vercel
```

## Serwer z własnymi zgłoszeniami

Z `MAP_SUBMISSIONS=1` serwer przyjmuje też zgłoszenia i głosy bez GitHuba oraz ma moderację
i podpisaną weryfikację. Ma wtedy własną bazę i potrzebuje komputera z trwałym dyskiem. Aby
to wypróbować, skopiuj `apps/registry/.env.example` do `apps/registry/.env` i ustaw zmienną.
Przykład zawiera testowe logowanie, które działa tylko na Twoim komputerze.

W środowisku produkcyjnym ustaw `NODE_ENV=production` i uruchom serwer za reverse proxy,
które zapewnia HTTPS.

| Zmienna | Do czego służy |
|---|---|
| `MAP_BASE_URL` | Publiczny adres `https`. Wymagany. |
| `MAP_DATA_DIR` | Wydania i baza danych |
| `MAP_SUBMISSIONS` | `1` włącza ten tryb |
| `HOST`, `PORT` | Adres nasłuchiwania. Domyślnie `127.0.0.1:4321`. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Aplikacja OAuth. Callback to `<MAP_BASE_URL>/auth/github/callback`. Bez żadnych uprawnień. |
| `MAP_MODERATORS` | Numeryczne identyfikatory kont GitHub, po przecinku |
| `MAP_SIGNING_KEY_FILE` | Klucz, który podpisuje zapisy weryfikacji |
| `MAP_TRUSTED_KEYS` | Klucze publiczne wcześniejszych kluczy podpisu |
| `MAP_TRUST_PROXY` | `1`, jeśli proxy ustawia `X-Forwarded-For` |
| `GITHUB_TOKEN` | Opcjonalny token bez uprawnień, dla wyższego limitu importu |

Utwórz klucz podpisu na serwerze, nie dodawaj go do Git i opublikuj klucz publiczny:

```bash
node apps/registry/src/keygen.ts > signing-key.pem
```

Uruchamiaj jeden proces na katalog danych. Limity zapytań są trzymane w pamięci.

## Dane

| Ścieżka w `MAP_DATA_DIR` | Zawartość | Czy da się odtworzyć |
|---|---|---|
| `releases/` | Jeden niezmienny plik na opublikowaną wersję | Te z `.map/` tak |
| `registry.db` | Konta, głosy, zgłoszenia, decyzje, zapisy weryfikacji | Nie |

Przy starcie serwer publikuje nowe wersje z `.map/` i buduje indeks wyszukiwania. Ponowny
start niczego nie zmienia. Plik wydania, którego treść nie zgadza się ze skrótem, jest
pomijany, a `/healthz` zwraca wtedy 503.

## Kopia zapasowa i odzyskiwanie

Kopiuj cały katalog danych. Gdy serwer działa, skopiuj bazę tak, a potem `releases/`:

```bash
sqlite3 data/registry.db ".backup 'backup/registry.db'"
```

Przed zmianą schematu serwer zapisuje `registry.db.v<N>.backup`. Aby wrócić, zatrzymaj
serwer, zastąp `registry.db` tym plikiem, usuń `registry.db-wal` i `registry.db-shm`
i uruchom poprzednią wersję serwera.

## Użycie z CLI

Pobierz indeks, a potem użyj dowolnej komendy:

```bash
MAP_REGISTRY=http://localhost:4321/registry.json map update
```

```bash
MAP_REGISTRY_API=http://localhost:4321 map add pattern/retrieval/chunking
```

W projekcie ustaw `registry.api` i `registry.trustedKeys` w `map.config.json`. Indeks jest
zapisany dla użytkownika w `MAP_HOME`, więc zastępuje domyślny rejestr do następnego
`map update`.
