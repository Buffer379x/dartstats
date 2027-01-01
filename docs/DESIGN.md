# Gestaltung

Gilt ab 0.3.0. Die Werte stehen in `frontend/src/ui/tokens.css`, die Bausteine in `frontend/src/ui/primitives.tsx`.

## Idee: die Anzeigetafel

DartStats liegt während des Spiels zwei bis drei Meter entfernt auf einem Tisch oder steht an der Wand. Daraus folgt alles Weitere.

1. **Die Zahl ist das Bild.** Der Rest füllt die Hälfte des Bildschirms, die einem Spieler gehört. Die Ziffern kommen aus einer eigenen, schmalen Schrift, in der 1 und 7 auch von weitem verschieden aussehen.
2. **Wer dran ist, steht auf Grün.** Die ganze Fläche des Spielers wird grün, nicht nur ein Rand oder ein Punkt. Im Team steht dort groß, wer von beiden wirft. Bei einem Bust wird sie kurz rot.
3. **Fläche heißt anfassen.** Was man antippen kann, liegt auf einer Fläche. Was man nur liest, steht ohne Kasten auf dem Grund und wird durch Abstand und feine Linien gegliedert.

## Regeln

| Thema | Regel |
|---|---|
| Grün (`--turn`) | nur für den aktiven Spieler und die eine wichtigste Aktion eines Bildschirms |
| Grün als Text (`--green`) | Links, der gewählte Bereich der Navigation, laufende Matches. Im Match: Checkout-Weg, geschlossene Cricket-Felder und Tasten, die Double oder Triple eintragen |
| Rot, Bernstein | Bust, Löschen und Fehler, Hinweise mit Handlungsbedarf. Sonst nirgends |
| Ergebnis | Zählt nur ein Leg und kein X01 oder Cricket, stehen die Punkte an der Stelle der Legs |
| Zahlen | Ziffernschrift (`.fig`): Punkte, Averages, Ergebnisse. Nie für Wörter |
| Text | Systemschrift, in 12, 13, 15, 17, 20 und 28 px. Keine Versalien, keine gesperrten Beschriftungen |
| Radien | 10 Bedienelement, 12 Block, 16 Dialog |
| Schatten | nur unter Dialogen. Keine Verläufe, kein Leuchten, kein Milchglas |
| Kästen | `Block` nur für zusammengehörige Bedienelemente. Kein Block in einem Block |
| Zustände | in Worten und nur, wenn sie etwas ändern. „Beendet“ steht nicht an jedem beendeten Match |
| Auswahl | die gewählte Variante hell auf dunkel (`--text` auf `--bg` umgekehrt), damit Grün die eine Aktion bleibt |
| Bewegung | nur als Antwort auf eine Handlung, höchstens 240 ms, aus bei reduzierter Bewegung |
| Berührung | mindestens 44 px. Kleiner gezeichnete Knöpfe haben eine größere Trefferfläche |

Hell und Dunkel sind getrennt festgelegt. Im Dunkeln heben sich bedienbare Flächen heller vom Grund ab, im Hellen sind sie weiß auf hellem Grau. Das Grün hat in beiden dieselbe Aufgabe, aber eigene Werte, damit weiße Schrift darauf überall mindestens 4,5:1 erreicht.

Diagramme haben höchstens zwei Reihen: Grün für den betrachteten Spieler, Blau für den Vergleich. Beide sind auch bei Farbfehlsichtigkeit unterscheidbar. Die Heatmap verwendet einen Farbton in Stufen. Verglichen wird auf dem Board ein Spieler nach dem anderen, in der Trefferverteilung stehen beide untereinander. Jedes Diagramm zeigt genaue Werte beim Berühren und mit den Pfeiltasten, Pos1 und Ende, und enthält für Screenreader eine Tabelle. Auf der Heatmap führen links und rechts um das Board, oben zum Rand und unten zum Bull. Beim Wechsel der Ansicht wird deren Überschrift vorgelesen, der erste Tab-Sprung führt an der Navigation vorbei.

Über längere Zeit werden Tage zu Wochen und Monaten zusammengefasst, die Checkout-Quote früher als der Average, weil ein Tag nur wenige Versuche hat. Zusammengefasst wird aus den Summen, nie aus Mittelwerten, und was gilt, steht neben dem Diagramm. Hinter jeder Quote steht beim Berühren, woraus sie entstand (`2/10`).

## Aufteilung nach Gerät

| | Handy | Tablet | Desktop |
|---|---|---|---|
| Navigation | Leiste unten: Start, Training, Verlauf, Statistik, Profil. Turniere über Start | Leiste links mit Symbol und Wort | Seitenleiste |
| Unterseiten | kleiner Titel mit Zurück-Pfeil | in der Leiste | in der Seitenleiste |
| Dialoge | Blatt von unten, lässt sich herunterziehen | Dialog in der Mitte | Dialog in der Mitte |
| Filter | hinter einem Knopf, die Auswahl steht darunter in Worten | offen | offen |
| Turnier | eine Runde zur Zeit, die aktuelle zuerst | Turnierbaum | Turnierbaum, Liga mit Tabelle neben den Begegnungen |
| Verlauf | Liste, dann das Match | Liste und Match nebeneinander | Liste und Match nebeneinander |

Ein laufendes Match bekommt auf allen Geräten den ganzen Bildschirm ohne Navigation:

```
Handy hoch      iPad hoch            iPad quer, Desktop        Handy quer
┌─────┬─────┐   ┌───────┬───────┐    ┌──────┬──────┬───────┐   ┌────┬────┬──────┐
│ 180 │ 219 │   │  180  │  219  │    │ 180  │ 219  │ Darts │   │180 │219 │Tasten│
│     │     │   ├───────┴─┬─────┤    ├──────┴─┬────┤       │   └────┴────┴──────┘
├─────┴─────┤   │Aufnahmen│Werte│    │Aufnah- │    │Tasten │
│  Tasten   │   ├─────────┴─────┤    │men     │Werte       │
└───────────┘   │    Tasten     │    └────────┴────┴───────┘
                └───────────────┘
```

Neben der Tafel teilen sich die Tasten die Höhe der Spalte. Im Hellen liegen sie auf einem dunkleren Grund (`--keypad`), wie bei der Tastatur des Systems. Auf dem Handy im Querformat stehen alle Tasten der Einzeldarts in sieben Spalten.

Ab drei Seiten wird aus den Hälften eine Zeile je Spieler, ab sechs entfällt auf dem Handy die Spalte „zuletzt“. Nichts verschiebt sich während der Eingabe: Der Leg-Gewinn erscheint in der Kopfzeile an der Stelle des Titels.

Die Startseite zeigt ihre Knöpfe erst, wenn das laufende Match geladen ist, höchstens 0,8 Sekunden später. Sonst rutschen sie unter dem Finger weg.

Im Turnier liegt auf einer Fläche, was sich öffnen oder spielen lässt. Begegnungen, auf die noch gewartet wird, haben nur eine Linie. Der Sieger steht kräftig, der Verlierer tritt zurück.

Die Anzeige für den Fernseher (`/tv`) ist dieselbe Tafel ohne Tasten. Alle Größen wachsen mit dem Bildschirm, weil dort die Grundschriftgröße (`rem`) steigt. Es gibt nichts zu bedienen außer der Code-Eingabe und den Knöpfen für Ansagen und den ganzen Bildschirm.

## Eingabe

- Einzeldarts: Über den Feldern liegen immer drei gleich breite Tasten, T20, T19 und T18. Führt der vorgeschlagene Checkout über andere Felder, ersetzen sie die Tasten von rechts. Felder, die bleiben, behalten ihren Platz. Eine 180 sind drei Berührungen.
- Der Rest zählt mit jedem Dart herunter, im Cricket erscheinen die Marks mit jedem Dart. Bei der Summe bleibt der bestätigte Rest stehen, der neue steht in der Eingabezeile, solange noch Ziffern fehlen können.
- Eine Taste nimmt zurück: erst den letzten Dart oder die letzte Ziffer, dann die vorige Aufnahme.
- Während einer Aufnahme lässt sich die Eingabeart nicht wechseln, damit keine Darts verloren gehen.
- Cricket: Jedes Feld hat eigene Tasten für Triple, Double und Single.
- Spiele mit Ziel (Shanghai, Halve-It, Bob's 27 und andere): Es gibt nur Tasten für Felder, die gerade zählen, und eine große für „Daneben“. Das Ziel steht auf der Tafel im selben Streifen wie sonst der Checkout-Weg. Punktabzug für eine Aufnahme ohne Treffer erscheint erst, wenn sie vorbei ist, und färbt die Fläche rot wie ein Bust.
- Wirft der Dart Bot, liegt sein Board über den Tasten, die darunter ihre Größe behalten. Die Darts erscheinen einzeln an der Stelle, an der sie stecken. „Überspringen“ trägt die Aufnahme sofort ein.
- Beim Ghost leuchten die getroffenen Felder (`--board-hit`), die übrigen treten zurück. Eine Summe erscheint als Zahl über dem leeren Board. Darunter steht, von wann das Leg ist.
- Tastatur: Die Kürzel stehen am Desktop unter der Tafel. Sie gelten auch, solange das Board statt der Tasten zu sehen ist.

## Was am ersten Entwurf nicht stimmte

Ausgangspunkt für 0.3.0 war eine Durchsicht aller Ansichten bis 0.2.0:

- Mintgrün markierte Navigation, Spieler, Knöpfe, Averages, Abzeichen und Diagramme zugleich und bedeutete deshalb nichts.
- Jeder Inhalt steckte in einem Kasten mit Rand und Schatten, oft Kasten in Kasten.
- Der Rest war auf dem iPad 60 bis 76 px hoch, während der Verlauf die größte Fläche einnahm und die Seitenleiste stehen blieb.
- Dauerhaft sichtbare Zustände ohne Aussage: „Synchron“, „Beendet“, „Mitglied“, „Aktiv“.
- Eine 180 mit Einzeldarts brauchte sechs Berührungen.
- Auf der Startseite führten drei Wege zu einem neuen Match, die Ergebnisse standen ohne Blick auf Sieg oder Niederlage da.
- Die Statistik begann mit einem Block aus Filtern, darunter acht gleich große Kacheln ohne Rangfolge.
- Auf dem iPhone waren Teile abgeschnitten: „Master“ in der Out-Regel, Karten im Profil, der Startknopf lag über der Spielerliste.

## Schrift

Sofia Sans Extra Condensed 700 (SIL Open Font License, 15 KB, Lizenz in `frontend/src/ui/fonts`). Sie liegt im Paket, es wird nichts nachgeladen.
