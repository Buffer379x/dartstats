# Spielregeln und Varianten

Diese Datei ist die fachliche Vorgabe für beide Engines: `frontend/src/engine` (TypeScript, rechnet offline auf dem Gerät) und `backend/app/Game` (PHP, entscheidet verbindlich). `shared/conformance/generated.json` enthält Spielverläufe mit erwartetem Ergebnis, die beide bestehen müssen. Nach einer Regeländerung: `npm run fixtures` im Ordner `frontend`.

Die Spielanleitungen in der App stehen unter `guide` in `frontend/src/i18n`. `guides.test.ts` rechnet ihre Beispiele mit der Engine nach, den übrigen Text prüft niemand von selbst: Wer eine Regel ändert, ändert ihn mit.

## Darts

`S1`–`S20`, `D1`–`D20`, `T1`–`T20`, `SB` (25), `DB` (50), `M` (daneben). Bull zählt als Doppel. Inneres und äußeres Single werden nicht unterschieden.

## Ablauf

- Eine **Seite** ist ein Spieler oder ein Team. 1 bis 16 Seiten, die Oberfläche ist auf bis zu 8 Teilnehmer ausgelegt.
- Seiten werfen reihum. In Teams wechseln die Mitglieder bei jeder Aufnahme der Seite; nach jeder vollen Runde von Leg-Eröffnungen beginnt das nächste Mitglied.
- Die erste Seite eröffnet Leg 1. Danach wandert die Eröffnung je Leg um eine Seite weiter. Jeder Satz wird von der nächsten Seite eröffnet.
- **First to n**: n Legs gewinnen den Satz, n Sätze das Match. **Best of n**: nur mit höchstens zwei Seiten und ungeradem n, Ziel ist die Mehrheit. Mit mehr Seiten wäre „Best of“ nicht eindeutig.
- **Plätze ausspielen** (`format.places`): nur X01 und Around the Clock, ein Leg, ab drei Seiten. Wer fertig ist, bekommt den nächsten Platz und wird übersprungen, die anderen werfen weiter. Das Match endet, wenn nur noch eine Seite übrig ist; sie bekommt den letzten Platz. Ab dem ersten Platz lässt es sich auch vorher beenden (`stop`), wer dann noch spielt, hat keinen Platz. Gewonnen hat Match und Leg nur Platz 1, alle anderen haben verloren. Cricket ist ausgenommen, weil dort jede Seite von den Marks und Punkten der anderen abhängt.
- Nach dem Matchende ist keine Aufnahme mehr möglich, nur Rückgängig oder Korrektur.

## X01

Startwert 2 bis 9999 (301, 501, 701, 901 als Auswahl).

| Regel | Straight | Double | Master |
|---|---|---|---|
| In | zählt sofort | erster zählender Dart ist ein Doppel | erster zählender Dart ist Doppel oder Triple |
| Out | letzter Dart beliebig | letzter Dart ist ein Doppel | letzter Dart ist Doppel oder Triple |

**Bust**: Rest unter 0, Rest 1 bei Double/Master Out, oder Rest 0 ohne gültigen Schlussdart. Die Aufnahme zählt 0 Punkte, der Rest und ein in dieser Aufnahme erreichter Einstieg werden zurückgesetzt. Die geworfenen Darts zählen für den Average.

### Quick Scoring (Summe)

- Summen, die mit drei Darts nicht möglich sind, werden abgelehnt (163, 166, 169, 172, 173, 175, 176, 178, 179; bei offenem Einstieg entsprechend mehr).
- Eine normale Aufnahme zählt drei Darts. Beim Checkout muss die Dartzahl angegeben werden, wenn weniger als drei gereicht hätten. Bei einem Bust ist sie optional, ohne Angabe gelten drei.
- Trifft jemand rechnerisch 0, aber ohne gültigen Schlussdart, wird „Bust“ eingegeben.
- Einzelne Treffer werden aus einer Summe **nie** abgeleitet.

### Checkout-Versuche

Ein Versuch ist ein Dart, der bei einem Rest geworfen wird, der mit genau diesem Dart beendet werden könnte.

- *Detailed*: wird Dart für Dart bestimmt. Sonderfall Rest 50 bei Double/Master Out: Die meisten stellen sich dort ein Doppel. Deshalb zählt der Dart nur als Versuch, wenn er der letzte der Aufnahme ist oder 25/Bull trifft. Welchem Doppel ein Versuch galt, steht nur bei Double Out fest. Bei Straight und Master Out beenden auch andere Felder das Leg, dort gibt es keine Quote je Doppel.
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

## Rundenspiele

Bei Shanghai, High Score, Halve-It und Baseball wirft jede Seite gleich viele Aufnahmen. Danach gewinnt die höchste Punktzahl das Leg. Steht es an der Spitze unentschieden, spielen alle eine weitere Runde, bis eine Seite allein führt.

**Ziel verfehlt** (`M`): Wo ein Ziel vorgegeben ist, steht `M` für jeden Dart ohne Wirkung, egal wo er steckt. Diese Darts zählen in der Trefferquote, erscheinen aber nicht in der Heatmap. Eine Aufnahme hat immer drei Darts, außer das Leg endet vorher. Außer bei High Score ist die Eingabe Dart für Dart.

| Modus | Einstellung | Regel |
|---|---|---|
| Shanghai | Runden 1 bis 20 (Auswahl 7, 10, 20) | Runde n zählt nur Treffer auf die Zahl n, mit ihrem Wert. Single, Double und Triple der Zahl in einer Aufnahme (Shanghai) gewinnen das Leg sofort |
| High Score | Runden 1 bis 50 (Auswahl 5, 10, 20) | Alle Punkte zählen. Eingabe auch als Summe |
| Halve-It | keine | Start mit 40 Punkten. Neun Runden: 15, 16, beliebiges Doppel, 17, 18, beliebiges Triple, 19, 20, Bull. Treffer zählen mit ihrem Wert. Ohne Treffer wird der Stand halbiert und aufgerundet |
| Baseball | keine | Neun Innings, Inning n auf die Zahl n. Single, Double, Triple bringen 1, 2, 3 Runs |

In Zusatzrunden geht es bei Shanghai und Baseball mit der nächsten Zahl weiter, nach der 20 mit Bull. Bei Halve-It bleibt Bull das Ziel.

## Around the Clock

Nacheinander 1 bis 20, dann Bull. Jeder Treffer rückt um ein Ziel weiter, auch mehrmals in einer Aufnahme. Wer Bull trifft, gewinnt das Leg sofort. Variante `hit`: `any` (jedes Segment der Zahl), `double` (nur Doppel, am Ende das innere Bull), `triple` (nur Triple, am Ende beliebiges Bull).

## Killer

Ab zwei Seiten. Jede Seite hat eine eigene Zahl von 1 bis 20, die beim Erstellen ausgelost und mit dem Match gespeichert wird, und 1 bis 9 Leben (Auswahl 3, 5). Es zählen nur Doppel:

- Das eigene Doppel macht zum Killer. Ist man es schon, kostet es ein eigenes Leben.
- Ein Killer nimmt mit dem Doppel einer anderen Seite dieser ein Leben.

Wer kein Leben mehr hat, scheidet aus und wird übersprungen. Die letzte Seite gewinnt das Leg. Die Aufnahme endet vorzeitig, wenn das Leg entschieden ist oder man sich selbst hinauswirft.

## Trainingsprogramme

Nur für eine Seite, ein Leg. Das Programm endet nach festem Ablauf, das Ergebnis ist die Punktzahl.

| Programm | Einstellung | Regel |
|---|---|---|
| Bob's 27 | keine | Start mit 27. Je eine Aufnahme auf Doppel 1 bis 20 und Bull (innen). Jeder Treffer zählt den Wert des Doppels, eine Aufnahme ohne Treffer zieht ihn einmal ab. Bei 0 oder weniger ist Schluss, das Ergebnis ist dann 0 |
| JDC Challenge | keine | 19 Aufnahmen: 10 bis 15 wie Shanghai, dann Doppel 1 bis 20 und Bull mit je einem Dart (50 Punkte je Treffer), dann 15 bis 20 wie Shanghai. Ein Shanghai bringt 100 Punkte extra |
| Zielübung | 1 bis 21 Ziele, 1 bis 100 Aufnahmen | Aufnahme für Aufnahme reihum auf die Ziele, in der Reihenfolge, in der sie gewählt wurden. Jeder Treffer ein Punkt. `S20` meint jedes Segment der 20, `SB` jedes Bull |
| Checkout-Training | Programm, Versuche, Aufnahmen je Versuch, Out-Regel | Je Versuch ein Rest, der wie im X01 mit Bust-Regel beendet werden soll |

Checkout-Programme:

- `catch40`: Die App legt es mit den Resten 61 bis 100 und je zwei Aufnahmen an. 3 Punkte mit höchstens zwei Darts, 2 Punkte mit drei, sonst 1 Punkt.
- `ladder`: Nach einem Checkout steigt der Rest um 1, sonst sinkt er um 1, nie unter den Startwert und nie über 501. Ergebnis ist der höchste beendete Rest.
- `fixed`, `random`: vorgegebene oder beim Erstellen ausgeloste Reste. Jeder Checkout ein Punkt.

## Trainingsempfehlungen

Feste Regeln, keine KI (`frontend/src/training/advice.ts`). Grundlage sind die eigenen X01-Werte der letzten 90 Tage, aus Matches und Training. Die Schwäche mit dem größten Abstand steht zuerst, höchstens drei werden genannt, jede mit den Zahlen dahinter.

| Schwäche | ab | wenn | Empfehlung |
|---|---|---|---|
| Checkout-Quote | 30 erfasste Versuche | unter 75 % des Richtwerts | Bob's 27 |
| ein Doppel | 20 Versuche darauf und 20 auf andere | nicht halb so gut wie die anderen | Zielübung auf dieses Doppel |
| Triple 20 | 150 einzeln erfasste Darts in 20, 1 und 5 | unter 75 % des Richtwerts | Zielübung auf T20 |
| Ende des Legs | 60 Aufnahmen | Average unter 75 % der First 9 | Catch 40 |

Die Richtwerte wachsen mit dem Average: Checkout-Quote 10 % bei 40 und 40 % bei 95, Triple 20 entsprechend 8 % und 34 %. Es sind gerundete Erfahrungswerte zum Einordnen, keine gemessenen Daten. Ist genug erfasst und nichts fällt auf, empfiehlt die App die JDC Challenge. Ist zu wenig erfasst, sagt sie das.

## Dart Bot

Computergegner in zehn Stärken, in allen Spielen und auch im Team. Für die Engine ist er ein Teilnehmer wie jeder andere: Seine Aufnahmen sind gewöhnliche `visit`-Ereignisse mit einzelnen Darts.

- **Wer wirft:** das Gerät, das eingibt (`frontend/src/match/botThrow.ts`). Der Server prüft die Aufnahme wie jede andere. Deshalb geht es auch offline.
- **Wie er wirft:** Er zielt auf die Mitte eines Felds. Der Dart landet normalverteilt darum, auf einem Board mit echten Maßen. Je stärker der Bot, desto kleiner die Streuung (34,7 bis 7,2 mm). Dazu kommt je Leg eine Tagesform von einigen Prozent. So trifft er statt der 20 eher die 1 oder 5 als ein Feld gegenüber.
- **Worauf er zielt:** X01: T20, sobald möglich den vorgeschlagenen Checkout, sonst das Feld, das den besten Rest lässt. Cricket: das höchste offene Feld, bei Rückstand Punkte. Killer: das eigene Doppel, dann die Seite mit den meisten Leben. Sonst das vorgegebene Ziel.
- **Stärke:** die Averages, die in der Auswahl stehen, gelten für 501 Double Out. Ein Test spielt sie nach.
- **Kein zweiter Versuch:** Der Zufall hängt nur an der Match-ID und der Nummer der Aufnahme. Neu laden oder Zurücknehmen ergibt dieselbe Aufnahme.
- **Zurücknehmen** nimmt alles bis zur letzten Aufnahme eines Menschen zurück. Für Aufnahmen des Bots bietet die App keine Korrektur an. Der Server unterscheidet sie nicht von anderen.
- **Wertung:** Kontext ist immer „Training“. Averages und Rekorde zählen, Siegquote, Serien und direkter Vergleich nicht.

## Ghost

Gegner aus den eigenen früheren Legs. Wie der Dart Bot ist er für die Engine ein gewöhnlicher Teilnehmer, für den das eingebende Gerät wirft.

- **Was er wirft:** echte Legs des angemeldeten Spielers mit denselben Regeln (alles außer dem Format), Aufnahme für Aufnahme wie eingegeben. Eine Summe bleibt eine Summe. Von Einzeldarts ist nur das Feld bekannt, deshalb leuchtet das Feld auf, statt dass ein Dart an einer erfundenen Stelle steckt.
- **Welche Legs:** nur zu Ende gespielte aus beendeten Matches mit angenommener Teilnahme, allein auf einer Seite. Bei verlorenen Legs weiß niemand, wie sie weitergegangen wären. Der Average des Ghosts liegt deshalb meist etwas über dem eigenen. X01 und Around the Clock: das Leg wurde beendet. Rundenspiele: alle regulären Runden gespielt oder vorher Shanghai geworfen. Legs mit über 500 Aufnahmen bleiben außen vor.
- **Auswahl:** „Zufällig“ ist die Vorgabe: bis zu zehn zufällige Legs in zufälliger Reihenfolge, für jedes Match neu gezogen. „Bestleistung“ sind die zehn besten Legs, das beste zuerst. „Zuletzt“ sind die zehn neuesten. „Vor 1 Monat“ (3, 6 Monate, 1 Jahr) sind die zehn neuesten, die mindestens so alt sind. Ein Zeitpunkt fehlt, wenn es keine gibt oder es dieselben wären wie beim vorigen. „Selbst auswählen“ zeigt alle Legs mit diesen Regeln, daraus sind es bis zu zehn in der angetippten Reihenfolge.
- **Ohne eigenes Leg** mit den gewählten Regeln lässt er sich nicht hinzufügen und ist ausgegraut.
- **Mehr Legs als vorhanden:** Er beginnt wieder beim ersten. Eine Revanche nimmt die Legs dessen, der sie startet, und geht mit dem nächsten weiter, außer bei „Bestleistung“ und „Zufällig“. Selbst gewählte bleiben nur, wenn dieselbe Person sie gewählt hat, sonst sind es zufällige.
- **Gleichstand in Rundenspielen:** Zusatzrunden hat er nicht, dort wirft er drei Fehlwürfe.
- **Nicht möglich:** Cricket und Killer, weil dort jede Aufnahme von den anderen abhängt, Teams und die Trainingsprogramme für eine Seite.
- **Zurücknehmen und Wertung** wie beim Dart Bot. Eine Korrektur, durch die spätere Aufnahmen des Ghosts in ein anderes Leg rutschen würden, lehnt die App ab. Dann hilft Zurücknehmen.
- **Fehlen die Legs** auf dem Gerät oder wurde in diesem Leg etwas anderes für ihn eingegeben, wirft er nicht von selbst, und die Tasten sind frei. Erfunden wird nichts.

## Rückgängig und Korrektur

Eingaben werden nie überschrieben, sondern als Ereignisse angehängt: `visit`, `undo` (letzte Aufnahme zurücknehmen), `amend` (eine frühere Aufnahme ersetzen), `stop` (übrige Plätze nicht ausspielen, auch das nimmt `undo` zurück). Danach wird das Match neu berechnet. Passt eine spätere Aufnahme nicht mehr zum korrigierten Verlauf, etwa weil das Leg früher endet, wird die Korrektur abgelehnt; dann hilft Rückgängig bis zu dieser Stelle.

## Turniere

Auslosung und Tabelle berechnet nur der Server (`App\Game\Draw`, `App\Services\Tournaments`).

- **K.-o.:** Die Reihenfolge der Teilnehmer ist die Setzliste. Die beiden Ersten können sich frühestens im Finale treffen. Ist die Zahl keine Zweierpotenz, setzen die Ersten in der ersten Runde aus.
- **Spiel um Platz 3:** zwischen den Verlierern der Halbfinals, ab vier Teilnehmern.
- **Liga:** jeder gegen jeden. In jeder Runde spielt jeder höchstens einmal. Mit Rückspiel trifft man sich in der zweiten Hälfte noch einmal.
- **Tabelle:** Siege, dann Differenz der Legs, dann gewonnene Legs. Wer in allem gleich ist, teilt sich den Platz. An der Spitze gibt es dann keinen alleinigen Sieger.
- **Saisons:** Die neue Saison übernimmt Regeln und Teilnehmer, beides lässt sich ändern. Die vorige ist damit beendet, auch wenn Matches offen sind, und ihr Sieger steht nach der Tabelle fest. Die Gesamttabelle zählt alle Saisons mit denselben Regeln für die Plätze zusammen. Ein Titel zählt für einen alleinigen ersten Platz einer beendeten Saison. Wer in anderer Aufstellung antritt, etwa im Team, ist ein eigener Teilnehmer.
- **Kampflos:** zählt als Sieg ohne Legs, weil keine gespielt wurden. In Statistiken kommt es nicht vor.

## Kennzahlen

| Kennzahl | Berechnung |
|---|---|
| 3-Dart-Average | Punkte ÷ Darts × 3, Bust-Aufnahmen mit 0 Punkten. In der Statistik eines Spielers nur X01, im einzelnen Match auch bei High Score und Checkout-Training |
| First 9 | wie oben, nur die ersten drei Aufnahmen jedes Legs |
| Bereiche | 0–39, 40–59, 60–99, 100–139, 140–179, 180 |
| Konstanz | Standardabweichung der Aufnahmen |
| Darts pro Leg | nur gewonnene Einzel-Legs, nur X01 und Cricket |
| Ergebnis eines Programms | bestes Leg des Matches, nur Einzelspieler. Zusatzrunden zählen nicht mit. Around the Clock: wenigste Darts eines beendeten Legs, auch auf den Plätzen. Killer: keins |
| Trefferquote eines Programms | Darts mit Wirkung ÷ geworfene Darts, nur bei Modi mit Ziel |
| Direkter Vergleich | Matches der Match-Statistik, in denen beide auf verschiedenen Seiten standen. Siege beider und die Legs, die jede Seite darin gewonnen hat. Bei mehr als zwei Seiten kann auch jemand anderes gewonnen haben, das zählt für keinen von beiden |
| Match-Statistik | nur beendete Matches mit Kontext „Wettkampf“ und mindestens zwei Seiten |

Die Statistik eines einzelnen Matches verwendet dieselben Berechnungen, zeigt aber immer alle Beteiligten, auch während des Spiels.

Abgebrochene Matches zählen nirgends. Statistiken eines Profils enthalten nur Matches, deren Zuordnung angenommen ist.

## Erfolge

Stufen in `backend/app/Services/Achievements.php`. Es zählen beendete Matches mit bestätigter Teilnahme.

| Erfolg | Grundlage | Stufen |
|---|---|---|
| Siege, Siege in Folge, Matches | Matches gegen andere, ohne Training | 1, 10, 50, 100, 250 / 3, 5, 10, 15, 20 / 10, 50, 100, 250, 500 |
| Turniersiege | K.-o.-Turniere und abgeschlossene Ligasaisons. Ein geteilter erster Platz zählt nicht, ebenso ein Titel ohne eigenes Match oder mit einem, dessen Teilnahme nicht bestätigt ist | 1, 3, 5, 10, 20 |
| 180er, höchstes Checkout | X01 aus Matches und Training | 1, 10, 50, 100, 250 / 40, 80, 100, 130, 170 |
| Kürzestes Leg | Darts für ein gewonnenes Leg X01 ab 501 | 30, 24, 18, 15, 9 |
| Bester Match-Average | X01 ab 501, mindestens 9 Darts | 40, 50, 60, 75, 90 |
| 9 Marks | Cricket, neun Marks in einer Aufnahme | 1, 5, 10, 25, 50 |
| Trainingseinheiten | beendete Trainings | 10, 50, 100, 250, 500 |
| Bob's 27 | Punkte am Ende, ohne auszuscheiden | 1, 100, 200, 400, 800 |
