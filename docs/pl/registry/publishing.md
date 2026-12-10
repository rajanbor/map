# Publikowanie

Repozytorium jest bazą danych rejestru. Zasób to katalog w [`.map/`](../../../.map/), pull
request jest propozycją, a strona pokazuje zasób, gdy opiekun projektu go zatwierdzi. Innej
drogi na publiczną stronę nie ma.

## Dodaj umiejętność przez link

Dla umiejętności, która ma już publiczne repozytorium na GitHubie, Twoje albo cudze.
Umiejętność tam zostaje, a MAP pokazuje ją z nazwą autora.

1. [Utwórz plik z linkiem](https://github.com/rajanbor/map/new/main?filename=.map%2Flinks%2Fowner-repository.yaml&value=repository%3A+https%3A%2F%2Fgithub.com%2Fowner%2Frepository%0Askills%3A%0A++-+path%3A+skills%2Fmy-skill%0A++++category%3A+engineering%0A++++tags%3A+%5Bfirst-tag%2C+second-tag%5D%0A).
   Nazwij go od właściciela i repozytorium albo edytuj plik, jeśli to repozytorium już go ma.
2. Wpisz repozytorium, katalog z `SKILL.md` i
   [kategorię](../../../.map/taxonomy.yaml).
3. Otwórz pull request. CI odczyta umiejętność i ją przeskanuje.
4. Opiekun ją sprawdzi, przypnie dokładną wersję i scali zmianę.

```yaml
repository: https://github.com/owner/repository
skills:
  - path: skills/my-skill
    category: engineering
    tags: [first-tag, second-tag]
```

Nazwa, opis, autor i licencja pochodzą z repozytorium. Bez znanej otwartej licencji MAP tylko
wymienia umiejętność: nie pokazuje jej treści, a `map add` nie działa. Jeśli to Twoja
umiejętność, dodaj plik `LICENSE`. Wszystkie pola opisuje
[format pliku z linkami](../../../library/docs/schemas/link.md).

Zmiana w repozytorium autora nie zmienia tego, co instaluje MAP. Najpierw opiekun musi
przypiąć nową wersję.

## Co pasuje do MAP

- Rozwiązuje jedno konkretne zadanie, które ludzie naprawdę mają.
- Opis mówi, co robi i kiedy jej użyć.
- Instrukcje działają same albo mówią, jakich narzędzi potrzebują.
- Wnosi coś, czego w MAP nie ma. Z dwóch do tego samego zadania zostaje lepsza.
- Autor i licencja są jasne, a skrypty robią tylko to, co opisano.

Sama popularność nie wystarcza. Nie przyjmujemy umiejętności, które tylko reklamują produkt.

## Opublikuj zasób

Dla treści, która nie ma własnego repozytorium.


1. Wybierz typ i kliknij **Utwórz**. GitHub otworzy nowy plik z wypełnionym szablonem
   i w razie potrzeby utworzy dla Ciebie fork.
2. Zmień `my-...` w ścieżce na swój identyfikator i wypełnij pola.
3. Kliknij **Propose changes** i otwórz pull request do `main`.
4. CI sprawdza format, a opiekun projektu przegląda i zatwierdza zmianę.

Strona aktualizuje się sama kilka minut po zatwierdzeniu i wtedy rusza głosowanie. Treść pisz
najlepiej po angielsku, bo to główny język rejestru.

| Typ | Do czego służy | Plik | |
|---|---|---|---|
| Umiejętność | Instrukcje, które agent wczytuje do zadania | `.map/skills/my-skill/SKILL.md` | [Utwórz](https://github.com/rajanbor/map/new/main?filename=.map%2Fskills%2Fmy-skill%2FSKILL.md&value=---%0Aname%3A+my-skill%0Adescription%3A+What+it+does.+Use+when+...%0Alicense%3A+MIT%0Ametadata%3A%0A++title%3A+My+Skill%0A++version%3A+%221.0.0%22%0A++author%3A+Your+Name%0A++category%3A+engineering%0A++tags%3A+first-tag%2C+second-tag%0A++updated%3A+%222026-01-01%22%0A---%0A%0A%23+My+Skill%0A%0AInstructions+for+the+agent.%0A) |
| Proces | Uporządkowana procedura z punktami kontrolnymi | `.map/workflows/my-workflow/README.md` | [Utwórz](https://github.com/rajanbor/map/new/main?filename=.map%2Fworkflows%2Fmy-workflow%2FREADME.md&value=---%0Atype%3A+workflow%0Aname%3A+My+Workflow%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Workflow%0A%0AContent.%0A) |
| Wiedza | Fakty i definicje | `.map/knowledge/my-knowledge/README.md` | [Utwórz](https://github.com/rajanbor/map/new/main?filename=.map%2Fknowledge%2Fmy-knowledge%2FREADME.md&value=---%0Atype%3A+knowledge%0Aname%3A+My+Knowledge%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Knowledge%0A%0AContent.%0A) |
| Narzędzie | Narzędzie i sposób bezpiecznego użycia | `.map/tools/my-tool/README.md` | [Utwórz](https://github.com/rajanbor/map/new/main?filename=.map%2Ftools%2Fmy-tool%2FREADME.md&value=---%0Atype%3A+tool%0Aname%3A+My+Tool%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Tool%0A%0AContent.%0A) |
| Zasady | Reguły, które muszą być spełnione | `.map/policies/my-policy/README.md` | [Utwórz](https://github.com/rajanbor/map/new/main?filename=.map%2Fpolicies%2Fmy-policy%2FREADME.md&value=---%0Atype%3A+policy%0Aname%3A+My+Policy%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Policy%0A%0AContent.%0A) |
| Ewaluacja | Zbiory danych, kryteria lub prompty oceniające | `.map/evals/my-evaluation/README.md` | [Utwórz](https://github.com/rajanbor/map/new/main?filename=.map%2Fevals%2Fmy-evaluation%2FREADME.md&value=---%0Atype%3A+evaluation%0Aname%3A+My+Evaluation%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Evaluation%0A%0AContent.%0A) |
| Specyfikacja | Kontrakt, według którego powstaje inna praca | `.map/specifications/my-specification/README.md` | [Utwórz](https://github.com/rajanbor/map/new/main?filename=.map%2Fspecifications%2Fmy-specification%2FREADME.md&value=---%0Atype%3A+specification%0Aname%3A+My+Specification%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Specification%0A%0AContent.%0A) |
| Implementacja referencyjna | Działający kod, który pokazuje wzorzec | `.map/references/my-reference/README.md` | [Utwórz](https://github.com/rajanbor/map/new/main?filename=.map%2Freferences%2Fmy-reference%2FREADME.md&value=---%0Atype%3A+reference%0Aname%3A+My+Reference+implementation%0Adescription%3A+One+sentence+that+says+what+this+is+and+who+needs+it.%0Aversion%3A+1.0.0%0Alicense%3A+MIT%0Aauthor%3A%0A++type%3A+name%0A++name%3A+Your+Name%0Acategories%3A+%5Bengineering%5D%0Atags%3A+%5Bfirst-tag%2C+second-tag%5D%0Aupdated%3A+2026-01-01%0A---%0A%0A%23+My+Reference+implementation%0A%0AContent.%0A) |
| Wzorzec | Decyzja architektoniczna z opisem kompromisów | `.map/patterns/<category>/<id>/` | [Zobacz szablon](../../../library/templates/PATTERN_TEMPLATE.md) |

Zasób może mieć więcej plików, na przykład przykłady lub skrypty. Umieść je w tym samym
katalogu.

## Pola

Każdy typ ma te same wymagane pola, więc wszystkie zasoby wyglądają na stronie tak samo. CI
odrzuca zasób niezgodny ze [schematem zasobu](../../../library/docs/schemas/resource.md).

| Pole | Na stronie | Zasady |
|---|---|---|
| `name` | Tytuł | W umiejętności `name` to identyfikator, a tytułem jest `metadata.title` |
| `description` | Tekst na karcie | Wymagane. Jedno lub dwa zdania |
| `version` | Wersja | Wymagane. `1.0.0` dla nowego zasobu |
| `license` | Licencja | Wymagane. [Identyfikator SPDX](https://spdx.org/licenses/) |
| `categories` (umiejętność: `category`) | Menu boczne | Wymagane. Identyfikator z [`taxonomy.yaml`](../../../.map/taxonomy.yaml) |
| `updated` | Data publikacji | Wymagane. Data tej wersji |
| `author` | Autor | Opcjonalne. Oznaczone jako niepotwierdzone |
| `tags` | Tagi | Opcjonalne |

## Zmień zasób

Edytuj pliki, zwiększ `version` i ustaw `updated`. CI odrzuca zmienioną treść pod wersją,
która jest już opublikowana.

## Głosy

Głos to reakcja 👍 w issue zasobu. Zaloguj się na stronie, aby głosować jednym kliknięciem,
albo zareaguj na GitHubie. GitHub liczy jeden głos na konto.

## Polskie tłumaczenie

Opis zasobu po polsku dodaj w [`docs/pl/index.json`](../index.json), pod kluczem
`<zasób>@<wersja>`. Bez tłumaczenia strona pokazuje opis po angielsku.

## Wiersz poleceń

CLI używa rejestru z ostatniego
[wydania na GitHubie](https://github.com/rajanbor/map/releases), więc `map add` znajdzie nowy
zasób po następnym wydaniu.

## Przez własny serwer rejestru

Dotyczy to tylko serwera uruchomionego z `MAP_SUBMISSIONS=1`. Każde zgłoszenie przegląda
moderator.

- **Strona.** Otwórz **Opublikuj** i wpisz treść, podaj publiczny adres GitHub albo prześlij
  pliki.
- **CLI.** Zgłoś zasób ze swojego projektu. Bez `--yes` komenda tylko pokazuje, co wyśle.

```bash
map publish skill/code-review --yes
```

- **API.** Zobacz [`POST /v1/submissions`](api.md#zgłoszenie-zasobu).

Wszystkie trzy drogi mają te same testy. Limity to 100 plików i 512 KB. Archiwa, linki
symboliczne i prywatne repozytoria nie są przyjmowane.

### Autor

| Wybór | Co widać |
|---|---|
| Anonimowo | „Autor anonimowy” |
| Imię lub pseudonim | Nazwa oznaczona jako niepotwierdzona |
| GitHub | Twoje konto GitHub, po zalogowaniu |

Wpisany adres GitHub nigdy nie jest dowodem własności. Anonimowe zgłoszenie przechodzi ten
sam przegląd. Jeśli publikujesz z konta, tylko to konto może później dodać nowe wersje pod
tym samym identyfikatorem.

### Stany

| Stan | Znaczenie |
|---|---|
| In review | Testy automatyczne zaliczone. Moderator sprawdzi zgłoszenie. |
| Changes requested | Przeczytaj notatkę, popraw i zgłoś ponownie. |
| Rejected | Notatka wyjaśnia powód. |
| Published | Dostępne w wyszukiwaniu, API i CLI. Jeszcze niezweryfikowane. |

Po zgłoszeniu dostajesz prywatny adres statusu. Zachowaj go, jeśli zgłaszasz bez konta.

Opublikowaną wersję można później objąć **kwarantanną** (ukryć na czas wyjaśniania)
lub **wycofać** (na stałe, z publicznym powodem), a zasób oznaczyć jako **wycofywany** (nadal
dostępny, ale niepolecany).

Publikacja nie znaczy, że zasób jest bezpieczny. Zobacz
[Weryfikację](../trust/verification.md).
