# Gestaltung

Gilt seit 0.3.0, überarbeitet für 0.10.0. Die Werte stehen in `frontend/src/ui/tokens.css`, die Bausteine in `frontend/src/ui/primitives.tsx`.

## Idee: die Anzeigetafel

DartStats liegt während des Spiels zwei bis drei Meter entfernt auf einem Tisch oder steht an der Wand. Daraus folgt alles Weitere.

1. **Die Zahl ist das Bild.** Der Rest füllt die Hälfte des Bildschirms, die einem Spieler gehört. Die Ziffern kommen aus einer eigenen, schmalen Schrift, in der 1 und 7 auch von weitem verschieden aussehen.
2. **Wer dran ist, steht auf Grün.** Die ganze Fläche des Spielers wird grün, nicht nur ein Rand oder ein Punkt. Im Team steht dort groß, wer von beiden wirft. Bei einem Bust wird sie kurz rot.
3. **Was zusammengehört, liegt auf einem Feld.** Jede Seite besteht aus Feldern (`Section`) mit Überschrift. Nichts steht frei auf dem Grund. Innerhalb eines Feldes gliedern feine Linien, und was man antippen kann, hebt sich als Fläche davon ab.
4. **Jede Seite ist gleich gebaut.** Oben der Titel, auf Unterseiten mit Zurück-Pfeil davor, rechts daneben die Aktion der Seite. Darunter die Auswahl (Zeitraum, Filter) als eigenes Feld, dann der Inhalt. Löschen steht immer als rote Zeile im letzten Feld.

## Regeln

| Thema | Regel |
|---|---|
| Grün (`--turn`) | nur für den aktiven Spieler und die eine wichtigste Aktion eines Bildschirms |
| Grün getönt (`--green-soft`) | was gewählt ist: Spiel, Zeitraum, Zeile in einer Liste. Der Umschalter mit zwei bis vier Möglichkeiten bleibt neutral, seine Auswahl liegt erhaben darauf |
| Grün als Text (`--green`) | Links, der gewählte Bereich der Navigation. Im Match: Checkout-Weg, geschlossene Cricket-Felder und Tasten, die Double oder Triple eintragen |
| Rot, Bernstein | Bust, Löschen und Fehler, Hinweise mit Handlungsbedarf, „Demo-Modus“ |
| Orange (`--guest`) | nur das Kennzeichen für Gäste (`GuestTag`), überall dasselbe |
| Sieg, Niederlage | `OutcomeTag`: getönt in Grün oder Rot, immer mit dem Wort. Steht vor dem Ergebnis, das rechts am Rand unter den anderen steht und mit der eigenen Seite beginnt. Nur aus eigener Sicht, bei fremden Matches steht „Sieg für Ben“ ohne Farbe |
| Themen | Scoring grün, Finish bernstein, Training beere, Matches und Turniere neutral (`--topic-*`). Das Zeichen vor der Überschrift ist der Ring des Logos, in dem je Thema ein anderes Viertel leuchtet. Balken und Linien im Feld haben dieselbe Farbe. Nie zwei Themen in einem Diagramm |
| Ergebnis | Zählt nur ein Leg und kein X01 oder Cricket, stehen die Punkte an der Stelle der Legs |
| Text | Sofia Sans, auf jedem Gerät dieselbe, in 12, 13, 15, 17, 20 und 28 px. Keine Versalien, keine gesperrten Beschriftungen |
| Zahlen im Text | in Zeilen, Tabellen und Listen dieselbe Schrift, kräftig, alle Ziffern gleich breit (`.fig-sm`, `.fig-md`) |
| Große Zahlen | die schmale Schwester (`.fig`, `.fig-lg`, `.fig-xl`): nur der wichtigste Wert eines Feldes, die Tafel im Match und ihre Zifferntasten. Nie für Wörter |
| Radien | 10 Bedienelement, 14 Feld, 18 Dialog |
| Schatten | nur unter Dialogen. Keine Verläufe, kein Leuchten, kein Milchglas |
| Felder | `Section` mit Überschrift, `Block` ohne. Ineinander und in Dialogen verlieren sie ihre Fläche von selbst, es gibt nie Kasten in Kasten. Kein Feld steht neben einer Lücke |
| Erklärungen | hinter einem Fragezeichen (`Hint`, über `hint` an `Setting`, `Toggle`, `Stepper`, `Section`), nie als Absatz auf der Seite. Sichtbar bleibt, was zum Weitermachen fehlt, und Text in Dialogen |
| Einstellungen | `Setting`: links der Name, rechts das Bedienelement, alle eines Feldes gleich breit. Sie gelten sofort, ohne „Speichern“. Nur der Anzeigename wird bestätigt |
| Datum | `PeriodPicker` und `DateField`, nie das Datumsfeld des Browsers |
| Zustände | in Worten und nur, wenn sie etwas ändern. „Beendet“ steht nicht an jedem beendeten Match |
| Auswahl am Board | Single, Double, Triple hell auf dunkel umgekehrt, weil Grün dort schon den Checkout-Weg zeigt |
| Bewegung | nur als Antwort auf eine Handlung, höchstens 240 ms, aus bei reduzierter Bewegung |
| Berührung | mindestens 44 px. Kleiner gezeichnete Knöpfe haben eine größere Trefferfläche |

Hell und Dunkel sind getrennt festgelegt. Grund, Feld und Bedienfläche sind drei Stufen: im Dunkeln jede heller als die vorige, im Hellen grau, weiß und wieder grau. In einem Feld zeigen die Variablen `--surface*` deshalb auf die Werte für Bedienflächen, Bausteine müssen nicht wissen, worauf sie liegen. Das Grün hat in beiden dieselbe Aufgabe, aber eigene Werte, damit weiße Schrift darauf überall mindestens 4,5:1 erreicht.

Diagramme haben höchstens zwei Reihen: die Farbe des Themas für den betrachteten Spieler, Blau für den Vergleich. Beide Paare sind auch bei Farbfehlsichtigkeit unterscheidbar. Nur der Punkteverlauf eines Matches zeigt alle zugleich: sechs Farben (`--chart-1` bis `--chart-6`), ab der dritten Linie dazu ein eigenes Strichmuster, ab der siebten grau. Jeder behält seine Farbe, auch wenn andere ausgeblendet sind. Die Heatmap verwendet einen Farbton in Stufen. Verglichen wird auf dem Board ein Spieler nach dem anderen, in der Trefferverteilung stehen beide untereinander. Jedes Diagramm zeigt genaue Werte beim Berühren und mit den Pfeiltasten, Pos1 und Ende, und enthält für Screenreader eine Tabelle. Auf der Heatmap führen links und rechts um das Board, oben zum Rand und unten zum Bull. Beim Wechsel der Ansicht wird deren Überschrift vorgelesen, der erste Tab-Sprung führt an der Navigation vorbei.

Über längere Zeit werden Tage zu Wochen und Monaten zusammengefasst, die Checkout-Quote früher als der Average, weil ein Tag nur wenige Versuche hat. Zusammengefasst wird aus den Summen, nie aus Mittelwerten, und was gilt, steht neben dem Diagramm. Hinter jeder Quote steht beim Berühren, woraus sie entstand (`2/10`).

## Aufteilung nach Gerät

| | Handy | Tablet | Desktop |
|---|---|---|---|
| Navigation | Leiste unten: Start, Training, Verlauf, Statistik, Profil. Turniere über Start | Leiste links mit Symbol und Wort | Seitenleiste |
| Unterseiten | Titel mit Zurück-Pfeil | ebenso, Spieler und Verwaltung in der Leiste | ebenso, in der Seitenleiste |
| Zeitraum | Blatt von unten mit den üblichen Zeiträumen und dem Kalender | klappt unter dem Feld auf | klappt unter dem Feld auf |
| Verwaltung | Liste der Bereiche, dann der Bereich | Umschalter oben | Bereiche links, Inhalt rechts |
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

Neben der Tafel teilen sich die Tasten die Höhe der Spalte. Im Hellen liegen sie auf einem dunkleren Grund (`--keypad`), wie bei der Tastatur des Systems. Auf dem Handy im Querformat stehen die Zahlen der Einzeldarts in sieben Spalten.

Unter der Tafel haben Summe, Einzeldarts und Board dieselbe Höhe (`--input`), damit sich beim Wechsel darüber nichts bewegt. Die Zahlenreihen teilen sich, was übrig ist, die letzte Zeile mit der Taste zum Wechseln bleibt gleich hoch. In Cricket brauchen auf dem Handy die Marks den Platz: Dort bleiben die Tasten niedrig, und das Board legt sich über die unteren Reihen, die sich darunter hervorscrollen lassen. `e2e/steady.spec.ts` prüft beides, auch dass der Titel auf jeder Seite auf derselben Höhe steht.

Ab drei Seiten wird aus den Hälften eine Zeile je Spieler, ab sechs entfällt auf dem Handy die Spalte „zuletzt“. Nichts verschiebt sich während der Eingabe: Der Leg-Gewinn erscheint in der Kopfzeile an der Stelle des Titels.

Die Startseite zeigt ihren Inhalt erst, wenn alles geladen ist, was ihn nach unten schieben kann (laufendes Match, Turniere, offene Anfragen), höchstens 0,8 Sekunden später. Sonst rutschen Knöpfe und Links unter dem Finger weg.

Später verschiebt sich dort nur etwas, wenn auf einem anderen Gerät etwas geschehen ist.

Die Spielanleitung (`<GuideDialog>`) ist für alle Spiele gleich gebaut: worum es geht neben einem Board, auf dem die Felder des Beispiels leuchten, dann nummerierte Schritte, ein oder zwei Aufnahmen mit Ergebnis und zuletzt die Einstellungen. In der Auswahl des Spiels steht nur die Zeile, die sie öffnet.

Eine Einladung zum Remote-Match erscheint als Karte oben über jeder Seite, nur nicht während eines Matches. „Später“ legt sie unter „Offene Anfragen“ auf der Startseite ab. Im Match selbst steht die Tafel schon da, und statt der Tasten sieht man, wer zugesagt hat. So ändert sich nichts an der Aufteilung, wenn es losgeht.

Der Chat ist eine Sprechblase in der Kopfzeile des Matches, die Zahl daran zählt ungelesene Nachrichten. Er öffnet sich als Dialog, auf dem Handy als Blatt über der Tastatur. Er unterbricht nie die Eingabe, und es gibt ihn nur im Remote-Spiel. Nach dem Match steht er unter der Statistik.

Im Turnier liegt auf einer Fläche, was sich öffnen oder spielen lässt. Begegnungen, auf die noch gewartet wird, haben nur eine Linie. Der Sieger steht kräftig, der Verlierer tritt zurück.

Die Anzeige für den Fernseher (`/tv`) ist dieselbe Tafel ohne Tasten. Alle Größen wachsen mit dem Bildschirm, weil dort die Grundschriftgröße (`rem`) steigt. Es gibt nichts zu bedienen außer der Code-Eingabe und den Knöpfen für Ansagen und den ganzen Bildschirm.

## Die Seite `/about`

Sie wirbt mit dem, was die App ist: oben die echte Tafel und das echte Board mit einem offenen Leg (`LastLeg`, dieselbe Engine), darunter Bilder aus der App. Einige davon stehen auf gezeichneten Geräten (`Device`: Laptop, iPad, Handy, Fernseher, reines CSS, Maße relativ zur Breite), damit man sieht, wo DartStats überall läuft. Die Geräte stehen nie hinter Text, und auf ihnen sind immer echte Bilder der App. Farben, Schrift und Bedienelemente sind die der App, nur die Überschriften sind größer (`--text-headline`, `--text-display`, nirgends sonst). Keine Überzeilen, keine Kacheln, kein Werbespruch am Namen. Die Bilder gibt es je Sprache und Design, für schmale Bildschirme vom Handy. Sie entstehen mit `ABOUT_SHOTS=1 npx playwright test about-shots --project=desktop-chromium` aus der Demo und werden nach sichtbaren Änderungen neu aufgenommen, mit `ABOUT_SHOTS=home,tv` nur die genannten. Der Service Worker lädt sie nicht vor.

## Zeitraum und Datum

Das Feld zeigt den Zeitraum in Worten („30 Tage“, „10. bis 20. Dez. 2026“). Es öffnet die üblichen Zeiträume und daneben einen Kalender. Ein Tipp auf einen üblichen wählt und schließt. Im Kalender sind es zwei Tage, in beliebiger Reihenfolge, dazwischen färbt sich das Band. Ein Tipp auf den Monat führt zur Übersicht des Jahres, damit auch weit zurückliegende Tage nah sind. Tage in der Zukunft sind gesperrt.

Mit der Tastatur: Pfeile für Tage und Wochen, Pos1 und Ende für die Woche, Bild auf und ab für Monate, mit Umschalt für Jahre, Enter wählt, Escape schließt. Die Woche beginnt je nach Sprache am Montag oder Sonntag.

## Eingabe

- Einzeldarts: Über den Feldern liegen immer drei gleich breite Tasten, T20, T19 und T18. Führt der vorgeschlagene Checkout über andere Felder, ersetzen sie die Tasten von rechts. Felder, die bleiben, behalten ihren Platz. Eine 180 sind drei Berührungen.
- Der Rest zählt mit jedem Dart herunter, im Cricket erscheinen die Marks mit jedem Dart. Bei der Summe bleibt der bestätigte Rest stehen, der neue steht in der Eingabezeile, solange noch Ziffern fehlen können.
- Eine Taste nimmt zurück: erst den letzten Dart oder die letzte Ziffer, dann die vorige Aufnahme. Danach steht dort, wo die nächsten Darts erscheinen, die zurückgenommene Aufnahme zum Wiedereintragen. Mit der ersten neuen Eingabe verschwindet sie.
- Wer zweimal dieselbe Stelle berührt, darf nichts verlieren: Was eine Ansicht wechselt, liegt in beiden Ansichten an derselben Stelle und ist gleich groß. Die Taste zwischen Feldern und Board ist deshalb immer die letzte unten rechts, „Rückgängig“ immer die oberste rechts.
- Während einer Aufnahme lässt sich die Eingabeart nicht wechseln, damit keine Darts verloren gehen.
- Cricket: Jedes Feld hat eigene Tasten für Triple, Double und Single.
- Spiele mit Ziel (Shanghai, Halve-It, Bob's 27 und andere): Es gibt nur Tasten für Felder, die gerade zählen, und eine große für „Daneben“. Das Ziel steht auf der Tafel im selben Streifen wie sonst der Checkout-Weg. Punktabzug für eine Aufnahme ohne Treffer erscheint erst, wenn sie vorbei ist, und färbt die Fläche rot wie ein Bust.
- Wirft der Dart Bot, liegt sein Board über den Tasten, die darunter ihre Größe behalten. Die Darts erscheinen einzeln an der Stelle, an der sie stecken. „Überspringen“ trägt die Aufnahme sofort ein.
- Beim Ghost leuchten die getroffenen Felder (`--board-hit`), die übrigen treten zurück. Eine Summe erscheint als Zahl über dem leeren Board. Darunter steht, von wann das Leg ist.
- Ein Dart lässt sich an seinem Platz ändern: antippen markiert ihn grün, die nächste Eingabe ersetzt ihn, „Rückgängig“ nimmt ihn heraus. Wäre die Aufnahme damit früher zu Ende, fallen die Darts danach weg.
- Bestätigen („Fertig“, im Profil abschaltbar): Nach dem letzten Dart legt sich das Ergebnis mit einer großen Taste über die Felder, die drei Darts darüber bleiben zum Ändern erreichbar. Beendet die Aufnahme Leg oder Match, steht das dabei. Die Taste nimmt in den ersten 350 ms nichts an, weil der letzte Dart an derselben Stelle lag. Bei der Summe ist „OK“ schon die Bestätigung, einen zweiten Schritt gibt es nicht.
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

## Was bis 0.9.0 nicht stimmte

Durchsicht aller Ansichten vor 0.10.0, hell und dunkel, auf Handy, Tablet und Desktop:

- „Was man nur liest, steht ohne Kasten“ ließ Werte, Listen und Diagramme frei auf dem Grund stehen. Was zusammengehört, war nur am Abstand zu erkennen.
- Zwei Schriften in einem Bedienelement: „301“ schmal, „X01“ daneben in der Systemschrift. Die Systemschrift sah auf jedem Gerät anders aus.
- Zwei Arten von Seitenkopf, mal mit, mal ohne Zurück. Die Aktion der Seite stand neben dem Titel, darunter oder unter der Liste.
- Datumsfelder des Browsers, auf dem Desktop je nach System in amerikanischer Schreibweise, „Von“ und „Bis“ getrennt.
- Einstellungen in wechselnder Breite und ohne Gruppen, im Profil sofort wirksam, in der Verwaltung erst nach „Speichern“.
- Fast alles grün oder grau: Ziele, Training und Checkout sahen gleich aus, Sieg und Niederlage waren nur kleiner grauer Text.
- Auf dem Desktop Zeilen von über 1100 px Breite, daneben leere Hälften.

## Schrift

Sofia Sans für Text und ihre Schwester Sofia Sans Extra Condensed 700 für große Zahlen (beide SIL Open Font License, Lizenz in `frontend/src/ui/fonts`). Die Textschrift ist variabel, zwei Dateien für die Buchstaben Westeuropas und alle übrigen lateinischen. Alle liegen im Paket, es wird nichts von anderen Servern geholt.
