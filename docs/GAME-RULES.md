# Spielregeln und Varianten

Diese Datei ist die fachliche Vorgabe für beide Engines: `frontend/src/engine` (TypeScript, rechnet offline auf dem Gerät) und `backend/app/Game` (PHP, entscheidet verbindlich). `shared/conformance/generated.json` enthält Spielverläufe mit erwartetem Ergebnis, die beide bestehen müssen. Nach einer Regeländerung: `npm run fixtures` im Ordner `frontend`.

## Darts

`S1`–`S20`, `D1`–`D20`, `T1`–`T20`, `SB` (25), `DB` (50), `M` (daneben). Bull zählt als Doppel. Inneres und äußeres Single werden nicht unterschieden.

## Ablauf

- Eine **Seite** ist ein Spieler oder ein Team. 1 bis 16 Seiten, die Oberfläche ist auf bis zu 8 Teilnehmer ausgelegt.
- Seiten werfen reihum. In Teams wechseln die Mitglieder bei jeder Aufnahme der Seite; nach jeder vollen Runde von Leg-Eröffnungen beginnt das nächste Mitglied.
- Die erste Seite eröffnet Leg 1. Danach wandert die Eröffnung je Leg um eine Seite weiter. Jeder Satz wird von der nächsten Seite eröffnet.
- **First to n**: n Legs gewinnen den Satz, n Sätze das Match. **Best of n**: nur mit höchstens zwei Seiten und ungeradem n, Ziel ist die Mehrheit. Mit mehr Seiten wäre „Best of“ nicht eindeutig.
- Nach dem Matchende ist keine Aufnahme mehr möglich, nur Rückgängig oder Korrektur.

## X01

Startwert 2 bis 9999 (301, 501, 701, 901 als Auswahl).

| Regel | Straight | Double | Master |
|---|---|---|---|
| In | zählt sofort | erster zählender Dart ist ein Doppel | erster zählender Dart ist Doppel oder Triple |
| Out | letzter Dart beliebig | letzter Dart ist ein Doppel | letzter Dart ist Doppel oder Triple |

**Bust**: Rest unter 0, Rest 1 bei Double/Master Out, oder Rest 0 ohne gültigen Schlussdart. Die Aufnahme zählt 0 Punkte, der Rest und ein in dieser Aufnahme erreichter Einstieg werden zurückgesetzt. Die geworfenen Darts zählen für den Average.

Weitere Plätze nach dem ersten Sieger ausspielen ist für Phase 2 vorgesehen.

### Quick Scoring (Summe)

- Summen, die mit drei Darts nicht möglich sind, werden abgelehnt (163, 166, 169, 172, 173, 175, 176, 178, 179; bei offenem Einstieg entsprechend mehr).
- Eine normale Aufnahme zählt drei Darts. Beim Checkout muss die Dartzahl angegeben werden, wenn weniger als drei gereicht hätten. Bei einem Bust ist sie optional, ohne Angabe gelten drei.
- Trifft jemand rechnerisch 0, aber ohne gültigen Schlussdart, wird „Bust“ eingegeben.
- Einzelne Treffer werden aus einer Summe **nie** abgeleitet.

### Checkout-Versuche

Ein Versuch ist ein Dart, der bei einem Rest geworfen wird, der mit genau diesem Dart beendet werden könnte.

- *Detailed*: wird Dart für Dart bestimmt. Sonderfall Rest 50 bei Double/Master Out: Die meisten stellen sich dort ein Doppel. Deshalb zählt der Dart nur als Versuch, wenn er der letzte der Aufnahme ist oder 25/Bull trifft.
- *Quick*: wird abgefragt, wenn in der Aufnahme ein Versuch möglich war, also eine Wurffolge mit diesem Ergebnis über einen Rest führt, der mit einem Dart zu beenden ist (169 → 49 nicht, 100 → 40 schon). Keine Antwort heißt „nicht erfasst“, nicht 0. War rechnerisch kein Versuch möglich, steht 0 fest.
- Die Checkout-Quote rechnet nur mit Aufnahmen, deren Versuche erfasst sind, und nennt diese Abdeckung.

## Cricket

Ziele 20 bis 15 und Bull. Single, Double, Triple ergeben 1, 2, 3 Marks, 25 einen und Bull zwei. Drei Marks schließen ein Ziel. Eingabe immer Dart für Dart.

| Variante | Weitere Treffer auf ein geschlossenes Ziel | Sieg |
|---|---|---|
| Standard | Punkte für die eigene Seite, solange ein Gegner das Ziel offen hat | alles geschlossen und mindestens so viele Punkte wie jeder Gegner |
| Cut-Throat | Punkte für jeden Gegner, der das Ziel offen hat | alles geschlossen und höchstens so viele Punkte wie jeder Gegner |
| No-Score | keine | wer zuerst alles schließt |

Der Sieg wird nach jedem Dart geprüft. Beim Cut-Throat kann dadurch auch eine Seite gewinnen, die gerade nicht wirft. **MPR** (Marks pro Runde) zählt nur Marks, die ein Ziel geschlossen oder Punkte gebracht haben.

## Rückgängig und Korrektur

Eingaben werden nie überschrieben, sondern als Ereignisse angehängt: `visit`, `undo` (letzte Aufnahme zurücknehmen), `amend` (eine frühere Aufnahme ersetzen). Danach wird das Match neu berechnet. Passt eine spätere Aufnahme nicht mehr zum korrigierten Verlauf, etwa weil das Leg früher endet, wird die Korrektur abgelehnt; dann hilft Rückgängig bis zu dieser Stelle.

## Kennzahlen

| Kennzahl | Berechnung |
|---|---|
| 3-Dart-Average | Punkte ÷ Darts × 3, nur X01, Bust-Aufnahmen mit 0 Punkten |
| First 9 | wie oben, nur die ersten drei Aufnahmen jedes Legs |
| Bereiche | 0–39, 40–59, 60–99, 100–139, 140–179, 180 |
| Konstanz | Standardabweichung der Aufnahmen |
| Darts pro Leg | nur gewonnene Einzel-Legs |
| Match-Statistik | nur beendete Matches mit Kontext „Wettkampf“ und mindestens zwei Seiten |

Die Statistik eines einzelnen Matches verwendet dieselben Berechnungen, zeigt aber immer alle Beteiligten, auch während des Spiels.

Abgebrochene Matches zählen nirgends. Statistiken eines Profils enthalten nur Matches, deren Zuordnung angenommen ist.

## Noch nicht umgesetzt

Shanghai, Around the Clock, High Score, Killer, Halve-It, Baseball und die Trainingsprogramme folgen in Phase 2 als weitere `GameMode`-Module. Ihre Regeln werden hier vor der Umsetzung festgelegt.
