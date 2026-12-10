# Wyszukiwanie i ranking

Strona, API, CLI i serwer MCP używają tej samej wyszukiwarki. Działa w pamięci, bez
internetu i bez modelu językowego.

## Co jest przeszukiwane

Nazwy, aliasy, identyfikatory, tagi, kategorie i opisy. Polska wersja strony szuka w polskich
opisach i nazwach kategorii. Każde słowo zapytania jest porównywane z każdym polem:

| Pole | Waga | | Dopasowanie | Mnożnik |
|---|---|---|---|---|
| Nazwa | 10 | | Całe słowo | 1 |
| Alias | 8 | | Początek słowa | 0,75 |
| Identyfikator | 7 | | Środek słowa | 0,45 |
| Tag | 6 | | Literówka | 0,35 |
| Kategoria | 4 | | | |
| Opis | 2 | | | |

Wynik to suma najlepszych dopasowań każdego słowa. Nazwa równa całemu zapytaniu dostaje
20 dodatkowych punktów, a nazwa, która się od niego zaczyna, 6. W słowach od 4 do 7 liter
dopuszczalna jest jedna literówka, a w dłuższych dwie. W opisach literówki nie są uznawane.

Synonimy, na przykład „rag” dla „retrieval augmented generation”, są w
[`.map/taxonomy.yaml`](../../../.map/taxonomy.yaml). Dopasowanie przez synonim daje 70%
punktów.

Gdy żaden zasób nie pasuje do wszystkich słów, pokazywane są te, które pasują do części
z nich, a wynik jest oznaczony jako częściowy.

## Sortowanie

| Sortowanie | Kolejność |
|---|---|
| Trafność | Punkty, potem nazwa. |
| Popularne | Głosy, potem punkty. |
| Najnowsze | Pierwsza publikacja. |
| Ostatnio zmienione | Najnowsza wersja. |

Głosy i weryfikacja nigdy nie zmieniają trafności. „Tylko zweryfikowane” to filtr.

## Głosy

Jedno konto ma jeden głos na zasób i może go cofnąć. Głosy mierzą zainteresowanie. Nie są
oznaką bezpieczeństwa i nie wpływają na weryfikację.
