# Model bezpieczeństwa

Zasoby to instrukcje i pliki napisane przez innych ludzi. MAP na każdym kroku traktuje je
jako niezaufane dane.

## Co robi MAP

- **Nigdy nie uruchamia treści zasobu.** CLI kopiuje pliki, a rejestr je odczytuje i skanuje.
  Skrypty zachowują prawo do uruchamiania tylko z `--allow-scripts`.
- **Sprawdza treść.** Każde pobranie jest porównywane ze skrótem z indeksu rejestru, a potem
  ponownie sprawdzane i skanowane na Twoim komputerze.
- **Ogranicza miejsce zapisu.** Instalacja zapisuje tylko w katalogu zasobu w `.map/`.
  Odrzuca ścieżki bezwzględne, `..`, linki i pliki zmienione lokalnie.
- **Pyta przed ryzykowną instalacją.** Skrypty i poważne ostrzeżenia w umiejętnościach,
  procesach, narzędziach i zasadach wymagają Twojej zgody.
- **Przypina wersje.** `map.lock` zapisuje wersję i skrót wszystkiego, co zainstalowano.

## Co robi rejestr

- Przyjmuje autorstwo z GitHuba tylko z zalogowanej sesji.
- Nie pokazuje zgłoszeń na publicznych stronach, w wyszukiwaniu ani w pobieraniu, dopóki
  moderator ich nie opublikuje.
- Wyświetla Markdown bez HTML, skryptów i zdalnych obrazów.
- Importuje tylko z `github.com` i nie podąża za przekierowaniami.
- Przypina każdą [umiejętność dodaną przez link](../registry/publishing.md) do jednego commita
  i skrótu każdego pliku, więc późniejsza zmiana autora nie zainstaluje się niezauważona.
- Odrzuca zapisy z innych stron, ogranicza liczbę i rozmiar żądań oraz zapisuje każdą decyzję
  moderatora w dzienniku, którego nie można edytować.
- Przechowuje numeryczny identyfikator i nazwę konta GitHub. Nie przechowuje adresów e-mail,
  tokenów dostępu ani adresów IP.

## Czego MAP nie może zrobić

- Udowodnić, że tekst jest nieszkodliwy. Skan znajduje tylko znane wzorce.
- Ochronić Cię przed tym, co agent zrobi z zatwierdzoną przez Ciebie instrukcją. Czytaj
  umiejętności przed instalacją i nie wyłączaj pytań agenta o zgodę.
- Ochronić rejestru, którego serwer lub klucz podpisu skradziono. W takiej sytuacji usuń
  klucz z `registry.trustedKeys`.

Aby zgłosić podatność, postępuj według [zasad bezpieczeństwa](reporting.md).
