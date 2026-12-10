# Weryfikacja

**Zweryfikowane** znaczy, że człowiek sprawdził jedną konkretną wersję według opublikowanych
zasad, a rejestr podpisał wynik. Nie jest to gwarancja, że zasób jest bezpieczny.

## Co jest sprawdzane

| Test | Metoda |
|---|---|
| Schemat, metadane, licencja i kategoria | Automat |
| Wersja jest nowa, a zależności istnieją | Automat |
| Pliki można bezpiecznie zapisać, bez linków i niebezpiecznych ścieżek | Automat |
| Skan sekretów, ukrytego tekstu, prób zmiany instrukcji i ryzykownych skryptów | Automat |
| Powtórzona treść i prawo do nazwy | Automat |
| Ocena działania | Człowiek |
| Przegląd bezpieczeństwa każdego pliku | Człowiek |

Niezaliczony test automatyczny zatrzymuje publikację. Wynik wymagający sprawdzenia musi
wyjaśnić recenzent. Oba testy wykonywane przez człowieka wymagają notatek, które są częścią
publicznego zapisu. Recenzent nie może zweryfikować zasobu, który sam zgłosił.

Skan znajduje znane problemy. Może przeoczyć nowe i może oznaczyć nieszkodliwy tekst, na
przykład w poradniku o prompt injection.

## Publikacja i weryfikacja to osobne kroki

Moderator może opublikować zasób bez weryfikacji. Jest wtedy oznaczony jako
„Niezweryfikowane”, a CLI podaje to samo. Autor, liczba głosów ani pole w pliku nigdy nie
sprawią, że zasób będzie zweryfikowany.

## Zapis

Zapis weryfikacji zawiera zasób, wersję, skrót treści, wersję zasad, wszystkie wyniki testów,
recenzenta, datę i podpis Ed25519.
[Format](../../../library/docs/schemas/verification-record.md)

Klienci sprawdzają go sami. Zasób jest pokazany jako zweryfikowany tylko wtedy, gdy:

1. zapis dotyczy tej wersji i dokładnie tej treści,
2. podpis jest poprawny,
3. ufasz temu kluczowi,
4. wersja nie została wycofana.

Jeśli cokolwiek jest niepewne, zasób nie jest zweryfikowany. Każda zmiana treści wymaga nowej
wersji, a nowa wersja zaczyna bez weryfikacji.

## W CLI

CLI domyślnie nie ufa żadnemu kluczowi. Dodaj klucz swojego rejestru:

```json
{ "registry": { "trustedKeys": ["ed25519:…"] } }
```

```bash
map verify --require-verified
```

## Wycofanie

Wycofanej wersji nie da się zainstalować. Po odświeżeniu rejestru `map verify`
i `map update` zgłaszają zainstalowane kopie. Wycofanie jest trwałe i ma publiczny powód.

## Obecny stan

Żaden zasób nie ma jeszcze zapisu weryfikacji. Wszystkie są oznaczone jako
„Niezweryfikowane”, dopóki opiekun projektu nie zakończy przeglądu.
