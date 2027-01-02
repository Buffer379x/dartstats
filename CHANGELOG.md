# Changelog

Format nach [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach [SemVer](https://semver.org/lang/de/). Der Abschnitt einer Version wird zum Text des GitHub-Releases.

## [Unveröffentlicht]

## [0.14.1] - 2027-01-02

### Neu

- Drei neue Stimmen für die Ansagen: „Caller“, „Ruhig“ und „Klar“, auf Deutsch und Englisch, auch ohne Internet. Auswählen und anhören im Profil, im Menü des Matches und auf der Anzeige für den Fernseher. Die Stimme des Geräts bleibt als vierte Möglichkeit
- `/about` zeigt DartStats jetzt auch auf Laptop, iPad, Handy und Fernseher, dazu Cricket und die Auswertung nach einem Match

### Behoben

- Kamen nach einer Pause mehrere Aufnahmen auf einmal an, wurde auch ein Leg noch angesagt, nach dem längst weitergespielt wurde

## [0.14.0] - 2027-01-02

### Neu

- Seite `/about`: stellt DartStats auf Deutsch und Englisch vor, mit Bildern aus der App und einem Leg zum Ausprobieren. Sie ist ohne Anmeldung erreichbar und zeigt keine eigenen Daten
- Bereich „Testdaten“ in der Verwaltung, mit dem Passwort geschützt: erfindet auf Knopfdruck Matches, Trainings, ein K.-o.-Turnier und eine Liga für die vorhandenen Spieler und löscht genau diese wieder. Solange es sie gibt, steht auf allen Geräten „Demo-Modus“, nur nicht während eines laufenden Matches
- Alles zurücksetzen gibt es dort in zwei Stufen: nur die Werte, oder auch die Gäste und auf Wunsch alle anderen Konten
- „Wie zuletzt“ auf der Seite für ein neues Match trägt Spieler und Einstellungen des letzten Matches ein. Der Button erscheint nur eine Zeit lang nach einem Match, im Profil einstellbar, voreingestellt sind 60 Minuten

### Geändert

- Ein einzelner Dart lässt sich an seinem Platz ändern: antippen, neu eingeben, fertig. Bisher rückte der neue Dart ans Ende
- „Eingabe bestätigen“ steht für alle auf „Immer“, auch für bestehende Konten. Im Profil lässt es sich ändern
- Nach einem Remote-Match gilt „Zur Startseite“ für alle, die noch das Ergebnis ansehen, ebenso eine Revanche
- Einladungen zu einem Remote-Match erscheinen nach ein bis zwei Sekunden statt nach drei bis fünf, und das Match beginnt schneller, wenn jemand zusagt
- Ein neues Match beginnt leer, ohne ausgewählte Spieler. „Wie zuletzt starten“ auf der Startseite ist entfallen
- Erklärungen stehen hinter einem Fragezeichen statt auf der Seite
- Gäste tragen ein orangefarbenes Kennzeichen
- In Listen steht „Sieg“ oder „Niederlage“ vor dem Ergebnis, damit die Ergebnisse untereinander stehen. Das eigene steht immer links
- Die eigenen Werte zurücksetzen verlangt jedes Mal das Passwort

### Behoben

- „Alles zurücksetzen“ meldete bei sehr vielen Matches nach 20 Sekunden einen Verbindungsfehler, obwohl es weiterlief
- Ein Backup, das nach einem unterbrochenen Update mit der alten Version entstanden ist, lässt sich wiederherstellen
- Bei englischer Browsersprache war die Anmeldeseite für Screenreader als deutsch ausgezeichnet

## [0.13.0] - 2027-01-02

### Neu

- Ein Remote-Match beginnt erst, wenn alle Mitspieler zugesagt haben. Sie bekommen die Einladung in der geöffneten App auf jeder Seite angezeigt und können mitspielen, ablehnen oder später antworten. Bis dahin wartet die Match-Ansicht und zeigt, wer schon dabei ist. Lokale Matches beginnen wie bisher sofort
- Chat im Remote-Match: eine Sprechblase oben mit der Zahl der ungelesenen Nachrichten. Neue Nachrichten erscheinen nach etwa einer Sekunde. Der Chat wird mit dem Match gespeichert und steht danach in der Match-Statistik
- „Eingabe bestätigen“ im Profil: Auf Wunsch zählt eine Aufnahme erst nach „Fertig“, nur im Remote-Match oder immer. So lässt sich ein Vertipper ändern, bevor der Nächste dran ist oder das Match endet. Beendet die Aufnahme ein Leg oder das Match, steht es dabei. Voreingestellt ist „Aus“

### Geändert

- „Mit Code beitreten“ und der Einladungscode für Matches sind entfallen, die Zusage in der App ersetzt beides. Der Code für den Fernseher und die Einladungslinks für neue Konten bleiben
- Änderungen von anderen Geräten erscheinen länger ohne Verzögerung, auch wenn die App eine Weile unbenutzt offen ist

### Behoben

- In Killer sagte die Ansage „1 Leben“, wenn jemand zum Killer wurde

## [0.12.0] - 2027-01-02

### Neu

- Punkteverlauf in der Match-Statistik: eine Linie für jeden Spieler zeigt, wie sich die Punkte Aufnahme für Aufnahme summiert haben, mit Ziel und für jedes Leg. In X01, Cricket Standard, Around the Clock, allen Rundenspielen und den Trainingsprogrammen mit Punkten. Ein Tipp auf einen Namen blendet dessen Linie aus
- Dem Ghost lassen sich bestimmte eigene Legs vorgeben, bis zu zehn in der gewünschten Reihenfolge, sortiert nach Datum oder Ergebnis

### Geändert

- Der Ghost wirft jetzt als Erstes zufällige eigene Legs statt der letzten. Ohne ein eigenes Leg mit den gewählten Regeln ist er ausgegraut
- „Wie zuletzt starten“ zeigt auf allen Geräten dasselbe, nämlich das zuletzt begonnene eigene Match, und steht unter „Mit Code beitreten“ und „Turniere“

### Behoben

- „Wie zuletzt starten“ blieb nach dem Zurücksetzen der Werte stehen, zeigte auf jedem Gerät etwas anderes und fehlte auf Geräten, auf denen noch kein Match begonnen wurde
- Beim Wechsel zwischen Tasten, Summe und Board sprang die Anzeige darüber, im Hochformat auf Handy und Tablet. Jetzt bleibt alles an seinem Platz
- Der Titel der Statistik stand etwas höher oder tiefer als auf den anderen Seiten

## [0.11.0] - 2027-01-02

### Neu

- Spielanleitung für jedes Spiel und jedes Trainingsprogramm: worum es geht, Schritt für Schritt, mit Beispielen und einer Erklärung der Einstellungen. Zu finden unter der Auswahl des Spiels und während des Matches im Menü
- Was auf einem anderen Gerät geschieht, erscheint nach wenigen Sekunden von selbst: neue, beendete, abgebrochene und gelöschte Matches, Spielstände, Anfragen, Spieler und Turniere
- Der Benutzername für die Anmeldung lässt sich im Profil ändern
- Eine zurückgenommene Aufnahme lässt sich mit einem Tipp wieder eintragen, solange noch nichts anderes eingegeben wurde

### Geändert

- Der Wechsel zwischen Tasten und Board liegt jetzt in beiden Ansichten an genau derselben Stelle unten rechts, in allen Spielen und Ausrichtungen, weit weg von „Rückgängig“. Das Board bleibt danach für das ganze Match
- „Jeder gibt selbst ein“ heißt jetzt „Remote-Match“ und steht immer bei den Spielern. Fehlt jemand mit eigenem Konto oder die Verbindung, sagt die App das, statt ein gewöhnliches Match zu beginnen

### Behoben

- Ein Match, das auf einem anderen Gerät beendet oder abgebrochen wurde, stand weiter als laufend auf der Startseite
- Antworten des Servers, die erst nach dem Abmelden oder nach einem Kontowechsel eintreffen, ändern nichts mehr
- Wer sich ohne Verbindung abgemeldet hatte, meldete damit auch das Konto wieder ab, das sich danach auf dem Gerät anmeldete
- Ein Gast, der angelegt wurde, während die Spielerliste lud, konnte wieder aus ihr verschwinden
- Auf dem Handy im Querformat war die Taste „Miss“ neben dem Board nur halb so hoch wie eine Fingerkuppe

## [0.10.0] - 2027-01-01

### Neu

- Zurück zur vorigen Version: Unter *Verwaltung → Softwareaktualisierung* genügt ein Knopf, falls eine neue Version nicht gefällt. Die Daten bleiben, vorher entsteht ein Backup
- Spielernamen ansagen lässt sich abschalten: Dann sind nur noch Punkte, Reste, Legs und das Match zu hören, auch auf der Anzeige für den Fernseher

### Geändert

- Neue Gestaltung aller Ansichten: Was zusammengehört, liegt auf einem gemeinsamen Feld mit Überschrift. Eine Schrift für alles, auf jedem Gerät dieselbe. Scoring, Finish und Training haben eigene Farben, Siege und Niederlagen sind auf einen Blick zu unterscheiden
- Zeiträume wählt man mit einem Tipp oder im Kalender statt in zwei Datumsfeldern, auch den vorigen Monat
- Profil und Verwaltung sind neu geordnet. Jede Einstellung sagt, was sie bewirkt, und gilt sofort
- Die Rangliste zeigt mit Balken, wie weit die Spieler auseinanderliegen

### Behoben

- Ein offline gespieltes Match zwischen zwei Gästen, die inzwischen zusammengeführt wurden, ließ sich nicht mehr übertragen
- Tippten im Spiel an verschiedenen Orten zwei Spieler gleichzeitig auf „Revanche“, entstanden zwei Matches

## [0.9.0] - 2027-01-01

### Neu

- Backup wiederherstellen ohne SSH: Unter *Verwaltung → Backups* genügen das Admin-Passwort und ein Code aus einer Datei auf dem Webspace. Vorher sichert die App den jetzigen Stand und holt ihn von selbst zurück, falls etwas nicht klappt. Wird die Seite geschlossen, geht es beim nächsten Besuch weiter
- Eigene Trainingsprogramme: Jede Einstellung im Training lässt sich unter einem Namen speichern und später mit einem Tipp wieder laden. Die Zielübung kennt jetzt auch eine eigene Liste aus bis zu 21 Feldern, auf die der Reihe nach geworfen wird

### Geändert

- Diagramme und Heatmap lassen sich mit den Pfeiltasten ablesen. Screenreader nennen beim Wechsel die neue Seite, jede Ansicht hat eine Überschrift

### Behoben

- Der Export der eigenen Daten dauerte bei sehr vielen Matches mehrere Minuten und konnte abbrechen. Jetzt sind es Sekunden

## [0.8.0] - 2027-01-01

### Neu

- Ergebnisse ansagen: Das Gerät spricht jede Aufnahme, den Rest, sobald er mit drei Darts zu schaffen ist, und gewonnene Legs und Matches, auf Deutsch oder Englisch. Einschalten im Menü des Matches, im Profil oder mit dem Lautsprecher auf der Anzeige für den Fernseher. Es gilt für das jeweilige Gerät und nutzt nur Stimmen, die ohne Internet auskommen
- Trainingsempfehlungen: *Training* zeigt, woran es gerade fehlt, und schlägt das passende Programm vor. Grundlage sind die eigenen X01-Werte der letzten 90 Tage: Checkout-Quote, einzelne Doubles, Triple 20 und das Ende des Legs. Bei jeder Empfehlung stehen die Zahlen dahinter
- Ausrüstung: Im Profil lassen sich Dart-Sets mit Barrel, Shaft, Flight und Gewicht anlegen. Wer angibt, seit wann welches in Gebrauch ist, sieht Average, First 9, Checkout-Quote und 180er je Dart-Set im Vergleich, auch für schon gespielte Matches. Die ganze Statistik lässt sich auf ein Dart-Set eingrenzen. Andere sehen davon nichts
- Erfolge: Elf Reihen mit je fünf Stufen, von der ersten 180 über das kürzeste Leg bis zu Turniersiegen, auch für alles schon Gespielte. Jede Stufe zeigt, wann sie erreicht wurde, und führt zum Match. Nach einem Match steht dort, was neu dazugekommen ist. Die Erfolge anderer sind in deren Statistik verlinkt, wenn sie diese nicht auf „Nur mich“ gestellt haben
- Ziele: Für jede Woche und jeden Monat lässt sich vornehmen, wie viele Matches, Trainingseinheiten, Trainingsminuten oder 180er es werden sollen. Die Startseite zeigt, wie weit es ist. Ziele sieht nur, wer sie gesetzt hat

## [0.7.0] - 2027-01-01

Nach dem Update auf jedem Gerät „Aktualisieren“ antippen, bevor mit „Jeder gibt selbst ein“ gespielt wird. Auf Geräten mit einer älteren Version wechselt die Eingabe nicht von selbst.

### Neu

- Mit Code einladen: *Neues Match* zeigt einen QR-Code und sechs Zeichen zum Abtippen. Wer ein eigenes Konto hat, tippt auf der Startseite auf „Mit Code beitreten“, steht sofort in der Aufstellung und landet beim Start von selbst im Match. Der Beitritt gilt als Zustimmung zu diesem Match
- Auf dem Fernseher zeigen: Im Menü eines laufenden Matches lässt sich eine große Anzeige starten. Am Fernseher oder einem anderen Gerät genügen die Adresse mit `/tv` und der Code, eine Anmeldung ist dort nicht nötig. Die Anzeige wechselt von selbst zum nächsten Match, endet nach 24 Stunden und lässt sich jederzeit beenden, auch auf der Startseite. Zu sehen sind nur Namen, Spielstand und die Werte aus dem Match
- Rangliste: *Statistik* zeigt alle Spieler nach Average, First 9, Checkout-Quote, höchstem Checkout, 180ern, Siegquote, Siegen oder Marks pro Runde, für jeden Zeitraum und auf Wunsch mit Training. Einen Platz gibt es erst ab genügend Darts, Versuchen oder Matches. Wer seine Statistik auf „Nur mich“ stellt, fehlt in der Liste der anderen
- Turniere: K.-o. mit bis zu 32 Teilnehmern und auf Wunsch Spiel um Platz 3 oder als Liga, in der alle gegeneinander spielen, auch mit Hin- und Rückspiel. Gespielt wird X01 oder Cricket, einzeln oder in Zweierteams. Eine Begegnung antippen startet das Match, danach geht es zurück zum Turnier. Wird ein Ergebnis korrigiert, ziehen Turnierbaum und Tabelle nach. Tritt jemand nicht an, lässt sich die Begegnung ohne Spiel entscheiden. Ein Turnier sehen alle, die mitspielen
- Saisons: Eine Liga geht mit „Neue Saison“ weiter, mit denselben oder geänderten Regeln und Teilnehmern. „Alle Saisons“ zeigt die Gesamttabelle mit Titeln und den Weg zu jeder früheren Saison
- Remote-Spiel: Mit „Jeder gibt selbst ein“ spielen zwei oder mehr Personen mit eigenem Konto an verschiedenen Orten gegeneinander. Die Eingabe wechselt mit dem Werfer auf sein Gerät, die anderen sehen zu. Die eigene letzte Aufnahme lässt sich auch dann noch zurücknehmen. Geht auch im Turnier und in der Liga

### Behoben

- Startseite: Die Knöpfe rutschten kurz nach dem Öffnen nach unten, sobald das laufende Match geladen war. Ein schneller Tipp ging daneben

## [0.6.0] - 2027-01-01

Nach dem Update auf jedem Gerät „Aktualisieren“ antippen, bevor gegen den Dart Bot oder den Ghost gespielt wird. Geräte mit einer älteren Version werfen nicht für sie.

### Neu

- Dart Bot: Computergegner in zehn Stärken, vom Einsteiger mit einem Average um 25 bis zum Profi um 95. Er spielt alle Spiele mit, auch mit mehreren Spielern, im Team und offline. Seine Darts erscheinen einzeln auf dem Board und streuen wie echte Würfe. Matches gegen ihn zählen als Training, nicht für die Siegquote
- Ghost: Gegner aus den eigenen früheren Legs, Aufnahme für Aufnahme wie damals geworfen. Zur Wahl stehen die Bestleistung, die letzten Legs und der Stand vor 1, 3, 6 und 12 Monaten. Möglich bei X01, Shanghai, Around the Clock, High Score, Halve-It und Baseball, auch mit weiteren Mitspielern. Offline geht es, wenn „Neues Match“ auf dem Gerät vorher einmal mit Verbindung geöffnet war
- Heatmap: Ein Feld antippen zeigt, wie oft es getroffen wurde und welchen Anteil die ganze Zahl hat. Daneben steht die Verteilung auf Triple, Double, Single, Bull und Fehlwürfe. „Wurf aufs Doppel“ zeigt, wo die Darts landen, wenn es auf ein Doppel geht, auch für ein einzelnes. Beim Vergleich lässt sich zwischen beiden Spielern umschalten. Das alles gibt es auch für ein einzelnes Match
- Statistik: Der Verlauf zeigt wahlweise 3-Dart-Average, First 9 oder die Checkout-Quote, über längere Zeit je Woche oder Monat zusammengefasst. Neu sind außerdem die Trainingszeit im Verlauf, gewonnene Legs und Sets, Siegesserien, die Bilanz je Spiel und die geworfenen Darts. Bei Bestwerten steht, wann sie erreicht wurden, mit dem Weg zum Match

### Behoben

- Treffer je Doppel: Bei Straight und Master Out galt ein Fehlwurf als Versuch auf das Doppel, obwohl auch andere Felder das Leg beenden. Diese Matches zählen dort nicht mehr mit
- Ein Match nach Mitternacht steht im Verlauf jetzt am richtigen Tag
- Wechselte auf einem Gerät das Konto, während ein Match noch übertragen wurde, konnte eine Kopie davon beim nächsten Konto landen

## [0.5.0] - 2026-12-31

Nach dem Update auf jedem Gerät „Aktualisieren“ antippen, bevor Plätze ausgespielt werden. Geräte mit einer älteren Version können solche Matches nicht anzeigen.

### Neu

- Plätze ausspielen: Bei X01 und Around the Clock mit einem Leg und mindestens drei Seiten werfen nach dem Sieg die anderen um Platz 2, 3 und so weiter. Das lässt sich über das Menü des Matches jederzeit beenden, der Sieg bleibt gewertet
- Direkter Vergleich: Wer in der Statistik einen Gegner wählt, sieht zuerst die Bilanz gegen ihn mit Siegen und Legs, auch je Spielmodus, die letzten gemeinsamen Matches und die Werte beider nebeneinander

### Behoben

- Wer ein Match nur verfolgt, sieht jetzt auch, wenn das Ende zurückgenommen und weitergespielt wird
- Nach Ablauf einer Sitzung konnte die nächste Person, die sich im selben Browser anmeldet, kurz Matches des vorigen Kontos sehen
- Ein zurückgenommenes und neu beendetes Match behielt manchmal die alte Endzeit

## [0.4.0] - 2026-12-31

Nach dem Update auf jedem Gerät „Aktualisieren“ antippen, bevor ein neues Spiel gespielt oder etwas zurückgesetzt wird. Geräte mit der alten Version können Matches der neuen Spiele nicht anzeigen.

### Neu

- Sechs weitere Spiele: Shanghai, Around the Clock, High Score, Halve-It, Baseball und Killer
- Trainingsprogramme: Bob's 27, JDC Challenge, Checkout-Training (Catch 40, Leiter, fester Rest, zufällige Reste) und Zielübung auf ein Feld nach Wahl
- Rekorde: Bestwert, Durchschnitt, Trefferquote und Verlauf je Spiel und Programm in der Statistik, der Bestwert auch vor dem Start und im Ergebnis
- Gäste mit einem anderen Spieler zusammenführen, alle Matches ziehen mit um
- Werte eines Spielers zurücksetzen, die eigenen unter *Profil*. Mitspieler behalten gemeinsame Matches
- *Verwaltung → System → Alles zurücksetzen* löscht alle Matches und auf Wunsch alle Gäste. Vorher entsteht ein Backup
- Geräte entfernen ihre Kopien von Matches, die anderswo gelöscht wurden

### Geändert

- Bestes, durchschnittliches und längstes Leg zählen nur X01 und Cricket

### Behoben

- Eine Eingabe ging verloren, wenn das Match im selben Moment auf einem anderen Gerät gelöscht wurde
- In Menüs fehlten Trennlinien

## [0.3.1] - 2026-12-31

### Neu

- Eigenes Favicon für kleine Größen, auch als `favicon.ico`

### Behoben

- Auf Servern mit der Apache-Standardkonfiguration fehlten alle Icons, auch das auf dem iOS-Home-Bildschirm. Dort ließen sich außerdem der Offline-Start und der Hinweis auf neue Versionen nicht einrichten

## [0.3.0] - 2026-12-31

### Neu

- Updates auf Knopfdruck unter *Verwaltung → Softwareaktualisierung*, ohne SSH und ohne GitHub-Zugang. Nur signierte Pakete, vorher ein Backup, automatisches Zurückwechseln bei Fehlern
- Die Installations-ZIP lässt sich über eine vorhandene Installation entpacken. So kommen 0.1.0 und 0.2.0 einmalig auf diese Version

### Geändert

- Neues Design für alle Ansichten. Beim Spielen füllt der Rest den Bildschirm, die Fläche des Spielers am Wurf wird grün
- iPad und Desktop zeigen im Match Spielstand, Aufnahmen, Werte und Eingabe zugleich, ohne Seitenleiste
- Weniger Berührungen: T20, T19, T18 oder der Checkout-Weg als eigene Tasten, im Cricket jedes Feld mit einer Berührung
- Die Zurück-Taste nimmt zuerst den letzten Dart zurück, danach die vorige Aufnahme
- Im Cricket erscheinen Marks und Punkte mit jedem Dart
- Startseite mit laufendem Match und Verlauf des Averages, Ergebnisse aus eigener Sicht
- Statistik: der Average zuerst, danach Scoring, Finish und Legs. Diagramme zeigen genaue Werte beim Berühren
- Verlauf in der unteren Leiste des Handys, Verwaltung und Gäste als Listen mit Aktionen
- Tastatur: E wechselt die Eingabeart, bisher D

### Behoben

- Ein auf einem anderen Gerät beendetes Match fehlte auf der Startseite in beiden Listen
- Übernahm ein anderes Gerät mitten in einer Aufnahme, zeigte das vorige einen falschen Rest
- Eine beim Abmelden noch laufende Anfrage konnte das Konto wieder anmelden
- Mehrere gleichzeitige Ladeversuche nach einer Störung konnten eine gerade eingegebene Aufnahme verwerfen
- Zwei schnelle Änderungen im Profil konnten sich gegenseitig aufheben
- „Best of“ ließ sich über den Wechsel der Spielerzahl auf eine gerade Zahl stellen
- Die Bereiche der Aufnahmen heißen jetzt so, wie gezählt wird: 60–99, 100–139, 140–179
- Ein nur auf diesem Gerät gespeichertes Match, das in einem anderen Tab gelöscht wurde, zeigte ohne Verbindung eine Fehlermeldung statt des Hinweises, dass es das Match nicht mehr gibt

## [0.2.0] - 2026-12-31

### Neu

- Statistik je Match mit Heatmap, Checkout-Quote, Doppel-Trefferquoten und Aufnahmen-Verteilung: während des Spiels, nach dem Match, im Verlauf und unter Statistik

### Geändert

- Neues Icon
- Einzeldarts sind die Standard-Eingabe, auch für bestehende Konten. Wer lieber Summen eingibt, stellt das in den Einstellungen um
- Auf dem Handy wechselt ein Symbol in der Kopfzeile die Eingabeart
- „Neues Match“ steht auf der Startseite nur noch im Schnellstart

### Behoben

- Nach dem Drehen oder Ändern der Fenstergröße blieb ein Teil der Ansicht im vorherigen Layout
- Ein auf einem anderen Gerät beendetes Match stand auf der Startseite weiter als laufend

## [0.1.0] - 2026-12-31

### Neu

- X01 mit freiem Startwert, In- und Out-Regeln, Legs und Sätzen
- Cricket: Standard, Cut-Throat und No-Score
- 1 bis 8 Teilnehmer, Teams und Gastspieler
- Quick und Detailed Scoring, Checkout-Vorschläge, Rückgängig und Korrektur
- Offline-Spiel mit verschlüsseltem Gerätespeicher und späterer Synchronisation
- Live-Ansicht auf weiteren Geräten und Übernahme der Eingabe
- Match-Historie, Statistiken und Trainingsspiele
- Konten mit Einladungslinks, Zuordnung von Gastprofilen
- Verwaltung mit Backups und Update-Anzeige
- Installation im Browser mit einer ZIP-Datei, alternativ geführt per SSH
- Tabellenpräfix, damit weitere Tabellen in derselben Datenbank Platz haben
- Update und Rollback über GitHub Actions oder von Hand
