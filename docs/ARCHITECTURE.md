# Architektur

Stand: Phase 1 (MVP). Fachregeln: [GAME-RULES.md](GAME-RULES.md), Schnittstelle: [API.md](API.md), Reihenfolge der Umsetzung: [ROADMAP.md](ROADMAP.md).

## Überblick

```
iPhone / iPad / Desktop (PWA)                    netcup Webhosting 1000
┌──────────────────────────────┐                ┌──────────────────────────────┐
│ React-Oberfläche             │   HTTPS/JSON   │ Laravel (ab PHP 8.3)         │
│ Engine (TypeScript)          │ ─────────────► │ Engine (PHP), verbindlich    │
│ IndexedDB: Matches + Outbox  │ ◄── Polling ── │ MySQL/MariaDB                │
│ Service Worker: nur App-Shell│                │ 1 Cronjob: schedule:run      │
└──────────────────────────────┘                └──────────────────────────────┘
```

Ein Repository, zwei Teile: `frontend/` wird beim Release kompiliert und in `backend/public` ausgeliefert. Produktion braucht nur PHP und eine Datenbank.

## Was netcup vorgibt

Quelle: netcup-Produktseite und Hilfeseiten, gelesen am 30.12.2026.

| Vorgabe | Folge |
|---|---|
| PHP 7.2–8.5 wählbar, CLI unter `/usr/local/php84/bin/php` | Mindestens PHP 8.3, empfohlen 8.4 oder neuer. Laravel 13 (Sicherheitsupdates bis Q1 2028) mit Symfony 7.4 LTS: Symfony 8 bräuchte PHP 8.4. `config.platform` in `backend/composer.json` hält die Pakete auf diesem Stand |
| 1 Datenbank, Version nicht angegeben | Tests gegen MariaDB 10.11 und MySQL 8.4; keine herstellerspezifischen SQL-Funktionen |
| 1 Cronjob | nur `artisan schedule:run`; nichts Fachliches hängt daran |
| 128 MB Speicher, 180 s Laufzeit | Backups und Exporte arbeiten in Blöcken |
| `open_basedir`: nur Document Root oder gesamter Webspace | Einstellung „Webspace“ ist Pflicht, weil `releases/` und `shared/` außerhalb des Document Root liegen |
| SSH ja, Node.js nein, kein Dauerprozess | Build in GitHub Actions, Polling statt WebSocket, Queue `sync` |

Nicht dokumentiert und deshalb vom Installer oder mit `dartstats-deploy check` zu prüfen: Datenbankversion, ob SSH und Webserver dieselben absoluten Pfade sehen, ob der Document Root über einen Symlink führen darf. Wegen der Pfadfrage sind alle Symlinks relativ und `config:cache` wird nicht benutzt.

## Entscheidungen

**1. Match als Ereignisfolge.** Gespeichert werden die Eingaben (`visit`, `undo`, `amend`, `stop`), nicht der Spielstand. Der Stand ergibt sich durch Nachspielen. Rückgängig, Korrektur, Wiederaufnahme, Offline-Sync und spätere Statistikänderungen brauchen dadurch keine Sonderlogik.

**2. Engine zweimal, einmal je Sprache.** Offline-Spiel verlangt Regeln auf dem Gerät, die verbindliche Prüfung verlangt sie auf dem Server ohne Node.js. Gegen Auseinanderlaufen schützen gemeinsame Testvektoren mit zufälligen Spielverläufen, die in CI gegen beide laufen.

**3. Genau ein Eingabegerät je Match.** Ein Match hat eine Eingabeberechtigung mit laufender Nummer (`leaseEpoch`), gebunden an ein Gerät. Andere berechtigte Personen können übernehmen; das erhöht die Nummer. Offline-Eingaben des alten Geräts werden danach mit `lease_lost` abgelehnt statt vermischt. Gleichzeitige Offline-Eingaben sind damit gezielt unterbunden. Alle anderen Geräte sehen live zu.

**4. Doppelte Buchungen sind ausgeschlossen.** IDs von Matches, Gästen und Ereignissen entstehen auf dem Gerät (UUID). Der Server erkennt Wiederholungen, prüft `baseVersion` unter Zeilensperre und erzwingt `unique(match_id, seq)`.

**5. Statistik als Projektion.** Beim Matchende entstehen Zeilen je Aufnahme, Dart und Ergebnis. Auswertungen lesen nur diese. `php artisan dartstats:rebuild-stats` baut sie jederzeit neu aus den Ereignissen auf. Die Statistik eines einzelnen Matches berechnet dagegen das Gerät (`frontend/src/engine/stats.ts`), damit sie auch während des Spiels und offline verfügbar ist. Die gemeinsamen Testvektoren stellen sicher, dass beide Wege dieselben Zahlen liefern.

**6. Ein Match, viele Profile.** `match_participants` verknüpft Profile mit dem Match. Wer eingetragen wird, sieht das Match und kann die Zuordnung ablehnen; wer will, stellt sein Profil auf „erst nach meiner Bestätigung“. Standard ist automatisch, weil sonst das normale Spiel mit einem Gerät lauter offene Bestätigungen erzeugt.

**7. Gäste sind vollwertige Profile.** `players` ist unabhängig von `users`. Bei Einladung mit Gastbezug wird das Gastprofil zum Profil des neuen Kontos. Ein bestehendes Konto stellt einen Antrag; nach Zustimmung werden die Teilnahmen umgehängt, der Gast bleibt als Verweis (`merged_into_id`) erhalten. Eigene Gäste lassen sich auch direkt zusammenführen, Administratoren können jeden Gast in jedes Profil überführen. Zwei Konten derselben Person: erst eines in der Verwaltung löschen, sein Profil wird dadurch zum Gast.

**8. Anmeldung per Session-Cookie.** Gleiche Domain, kein Token im JavaScript. Offline-Daten liegen verschlüsselt in IndexedDB (AES-GCM). Der Schlüssel kommt nach der Anmeldung vom Server und liegt nicht extrahierbar im Browser. Beim Abmelden werden alle Daten gelöscht. Läuft die Sitzung ab, wird nur der Schlüssel entfernt: Nicht übertragene Matches bleiben erhalten, sind aber erst nach erneuter Anmeldung lesbar. Das gilt auch, wenn das Gerät länger offline ist, als die Sitzung dauern darf. Datensätze sind je Konto getrennt, und ein Kontowechsel in einem Tab lädt alle anderen neu.

**9. Service Worker speichert nur die App-Shell.** API-Antworten werden nie dort abgelegt. Eine neue Version wird gemeldet und erst auf Wunsch aktiviert, nie während einer Eingabe.

**10. Update-Knopf in der App, aber kein beliebiges Nachladen.** Zuerst verworfen, weil der Knopf ein GitHub-Token mit Schreibrecht auf dem Webspace gebraucht hätte. Jetzt holt sich die App das fertige Paket selbst, ein Token ist nicht nötig. SSH auch nicht. Damit daraus kein Einfallstor wird:

- Nur Administratoren, nur nach erneuter Passworteingabe. Die Anfrage enthält allein die Versionsnummer, keine Adresse und keine Datei.
- Das Paket muss mit dem Schlüssel des Release-Workflows signiert sein (ECDSA P-256, `backend/resources/update-key.pem`). Signiert sind Dateiname und Prüfsumme. Der private Schlüssel liegt nur als Secret in der GitHub-Umgebung `release`, die nur Tags `v*` benutzen dürfen. Signiert wird in einem eigenen Job, der keinen Code von Abhängigkeiten ausführt.
- Nur neuere Versionen, keine Vorabversionen. Ein gekapertes Admin-Konto kann also höchstens das nächste echte Release einspielen.
- Kein Shell-Aufruf, alles läuft in PHP.

Was bleibt: Wer das GitHub-Konto übernimmt, kann signierte Releases bauen. Das gilt für jeden Update-Weg. Außerdem darf der PHP-Prozess den Programmordner beschreiben, was auf diesem Hosting ohnehin so ist.

Der Wechsel läuft in zwei Anfragen (`App\Services\Updater`, `App\Services\ReleaseSwitch`). Die alte Version prüft, entpackt, wartet auf das Ende laufender Anfragen, sichert und tauscht die Ordner. Die erste Anfrage danach landet schon bei der neuen Version: Sie passt die Datenbank an, prüft sich selbst und schaltet bei einem Fehler zurück, auch bei einem harten Abbruch von PHP. `public/index.php` lädt dafür `ReleaseSwitch` vor allem anderen, deshalb darf diese Klasse keine weiteren Klassen brauchen. `shared/storage/app/private/update.json` hält den Stand fest, so repariert die nächste Anfrage auch ein abgebrochenes Update. Nicht abgedeckt ist ein Abbruch genau zwischen den beiden Umbenennungen, siehe [UPDATE-GUIDE.md](UPDATE-GUIDE.md#wenn-etwas-hängt).

Zurück zur vorigen Version geht es mit denselben zwei Anfragen in umgekehrter Richtung (`Updater::goBack`). Die Anfrage kann keine Version aussuchen, nur die nächstältere unter `releases/` bestätigen. Sie wurde bei ihrer Installation geprüft, und wer dort Dateien ändern kann, könnte es auch in `current`. Den Abschluss übernimmt die ältere Version, deshalb muss sie ihn schon kennen und darf nicht unter `rollback-floor` liegen. Startet sie nicht, schaltet sie selbst zurück. Die Versionen bis 0.9.0 löschen dabei ihren Ordner, ab 0.10.0 bleibt er liegen.

**11. Browser-Installer, der sich selbst abschafft.** Die Installations-ZIP enthält die fertige Ordnerstruktur und `current/public/install.php`. Drei Sperren schützen ihn: ein Einmal-Code aus einer Datei außerhalb des Document Root, die Pflicht zu HTTPS und die Prüfung auf `shared/.env`. Diese Datei entsteht erst als letzter Schritt durch Umbenennen; ab dann wird jeder Aufruf abgelehnt. Nach der Installation löscht sich die Datei. Liegt sie neben einer vorhandenen `.env`, wurde die ZIP über eine Installation entpackt: Dann schließt die Startseite das Update ab und entfernt sie. `install.php` ist deshalb der letzte Eintrag der ZIP. Der erste ist eine `maintenance.php`, damit die alte Version nicht weiterläuft, während sich ihre Dateien ändern. Der Update-Knopf überspringt sie beim Entpacken.

**12. Präfix für alle Tabellen.** Der Tarif enthält eine Datenbank, also muss DartStats sie teilen können. `DB_PREFIX` gilt für Tabellen, Indizes und Fremdschlüssel. Befehle, die die ganze Datenbank leeren (`migrate:fresh`, `db:wipe`), sind in Produktion gesperrt. Bevor Installation oder Wiederherstellung Tabellen löschen, prüft `App\Services\Tables`, ob sie wirklich zu DartStats gehören, und bricht sonst ab.

**13. Kurze Codes statt weiterer Rechte.** Für die Anzeige am Fernseher gibt es einen Code zum Abtippen und als QR-Code. Die Codes liegen in der Cache-Tabelle statt in eigenen Tabellen. Sie gelten nur Stunden, ein verlorener Code ist durch einen neuen ersetzt, und nach einem Code-Rollback stören keine unbekannten Tabellen. Bis 0.12.0 gab es auch Codes zum Beitreten. Sie sind seit der Zusage in der App (15) überflüssig.

Die Anzeige ist die einzige Stelle, an der Matchdaten ohne Anmeldung sichtbar sind. Deshalb: nur nach ausdrücklichem Start durch eine Person mit Eingaberecht, 8 Zeichen aus 31 (rund 850 Milliarden Möglichkeiten), Sperre nach 20 Fehlversuchen je Minute und Adresse, 24 Stunden Laufzeit, jederzeit beendbar, und nur Namen und Spielstand.

**14. Turniere speichern nur die Auslosung.** Runden, Tabelle und Sieger folgen bei jedem Lesen aus den verknüpften Matches. Ein Ergebnis steht damit an genau einer Stelle: Eine Korrektur, ein zurückgenommenes Ende oder ein gelöschtes Match ändert auch den Baum. Ist danach jemand anders weitergekommen, zählt ein schon gespieltes Match der nächsten Runde dort nicht mehr. Bei höchstens 240 Begegnungen ist das Rechnen billig.

Eine Liga ist keine eigene Tabelle. Jede Saison ist ein Turnier mit derselben `league_id`, die erste trägt die eigene ID. Wer in einer Saison mitspielt, sieht alle. Eine neue Saison beendet die vorige, ohne etwas zu sperren: Ein offline gespieltes Match, das später ankommt, zählt dort noch.

Die neuen Tabellen haben keine Fremdschlüssel auf ältere. Nach einem Code-Rollback kennt die ältere Version sie nicht, und ihre Wiederherstellung könnte sonst `players` nicht ersetzen.

**15. Remote-Spiel ist ein wanderndes Eingaberecht.** Es bleibt bei genau einem Gerät, das eingibt. In einem Match mit `remote` übernimmt das Gerät des Werfers die Eingabe von selbst, sobald es an der Reihe ist, mit derselben Übernahme wie von Hand. So gelten alle Regeln für Versionen, Konflikte und Korrekturen weiter, und ohne WebSockets genügt das Abfragen alle 2 Sekunden. Das Gerät nennt dabei den Stand, den es kennt, und der Server lehnt ab, wenn inzwischen etwas geschehen ist. So nimmt keine verspätete Anfrage jemandem die Eingabe weg, und niemand gibt versehentlich für den Falschen ein. Jedes Gerät übernimmt einen Zug nur einmal, auch nach dem Neuladen. Deshalb kann die andere Seite ihre Aufnahme zurücknehmen oder für jemanden eingeben, dessen Gerät aus ist. Für Gäste gibt ein, wer das Match angelegt hat. Abbrechen und auf dem Fernseher zeigen darf es nur, wer es angelegt hat oder ausdrücklich als Scorekeeper bestimmt ist, denn das Eingaberecht bekommen die Mitspieler hier ohne Zutun des Erstellers. Der Dart Bot wirft auf dem Gerät, das zuletzt eingegeben hat.

Es beginnt erst, wenn alle mit eigenem Konto zugesagt haben. Bis dahin steht das Match auf `waiting`, und der Server nimmt keine Eingaben an. `waiting` gilt nur, solange noch nichts eingegeben ist: Eine ältere Version kann ein solches Match nach einem Rollback spielen, ohne die Markierung zu entfernen. Die Zusage ist dieselbe wie bei „Matches bestätigen“ (`consent`), es gibt also keinen zweiten Weg, an einem Match teilzunehmen. Die Einladung erscheint in der geöffneten App auf jeder Seite, mit dem ohnehin laufenden Abgleich. Eine Benachrichtigung bei geschlossener App gibt es nicht: Web Push läuft über die Server von Apple, Google und Mozilla.

Der Chat fragt jede Sekunde nach neuen Nachrichten, nach 10 Minuten ohne Nachricht und ohne Bedienung alle 5 Sekunden, im Hintergrund gar nicht. Offen gehaltene Anfragen (Long Polling, SSE) wären kaum schneller, belegen auf Webhosting aber je Gerät dauerhaft einen der wenigen PHP-Prozesse. Eigene Nachrichten erscheinen sofort. Nachrichten eines Matches werden nacheinander gespeichert, damit beim Abfragen nach einer Nummer keine kleinere mehr nachkommt. Sie gehören zum Match, stehen in der Match-Statistik und im Backup und verschwinden mit ihm.

**16. Ansagen brauchen keinen fremden Dienst.** Drei Stimmen liegen als fertige Aufnahmen im Paket, für jede Zahl und jede feste Ansage eine ([scripts/voices](../scripts/voices/README.md)). Sie sind künstlich erzeugt, in der App läuft kein Sprachmodell. Eine Datei je Stimme und Sprache wird erst geholt, wenn sie jemand einschaltet, und bleibt dann auf dem Gerät. Was keine Aufnahme hat, vor allem Namen, spricht die Sprachausgabe des Browsers. Deren Stimmen senden zum Teil jeden Namen und jede Zahl an den Hersteller, benutzt werden deshalb nur solche mit `localService`. Die Einstellung gehört zum Gerät und nicht zum Konto, damit nicht jedes Handy im Raum spricht.

**17. Ausrüstung hängt an der Zeit, nicht am Match.** Ein Dart-Set weiß, von wann bis wann es in Gebrauch war. Welches zu einem Match gehört, folgt aus dessen Beginn. So zählen auch offline gespielte und ältere Matches richtig, ein falsches Datum lässt sich nachträglich berichtigen, und am Match muss niemand etwas auswählen. Sehen und ändern kann die Ausrüstung in der App nur die Person selbst. Backups enthalten sie wie alle anderen Daten, auch private Statistiken und Ziele: Wer Backups herunterladen darf, kann sie dort lesen. Sie gehört zum Konto, nicht zum Spielerprofil. So findet sie niemand, der das Profil nach einer gelöschten Anmeldung übernimmt, auch wenn eine ältere Version die Zeilen beim Löschen liegen ließ.

**18. Erfolge werden nicht gespeichert.** Sie folgen bei jedem Aufruf aus den Statistiktabellen, in der Reihenfolge, in der die Matches endeten. So gelten sie sofort auch für Früheres, und eine Korrektur, ein gelöschtes oder zusammengeführtes Match nimmt zurück, was darauf beruhte. Ziele sind Einstellungen des Kontos, ihr Stand ist die Statistik seit Montag oder Monatsbeginn in der Zeitzone des Geräts.

**19. Wiederherstellen in der App, in Schritten.** Ein Admin braucht dafür sein Passwort und einen Code aus einer Datei auf dem Webspace, wie beim Installer. Während die Daten ersetzt werden, ist niemand angemeldet, und eine Anfrage darf nicht beliebig lange dauern. Deshalb steht der Stand in `restore.json`, jeder Aufruf erledigt ein Stück (`App\Http\Restoring`), und wie weit eine Tabelle geladen ist, wird in derselben Transaktion wie ihre Zeilen vermerkt. So fehlt nach einem Abbruch keine Zeile, und keine ist doppelt. Vor jedem Schritt wird geprüft, dass es noch dieselbe Datei und dieselbe Datenbank ist wie am Anfang. Gelingt es nicht, lädt die App das Backup von vorher und gibt dabei nie auf, denn ohne SSH könnte sonst niemand mehr helfen. Updates und `dartstats-deploy` warten so lange.

## Datenmodell

```
users 1──0..1 players 1──n match_participants n──1 matches 1──n match_events
                 │                                    │
                 └── merged_into_id                   ├──n match_visits ──n match_darts   (Projektion)
player_claims, invitations, settings                  ├──n match_results                 (Projektion)
                                                      └──n match_scorekeepers
```

| Tabelle | Inhalt |
|---|---|
| `users` | Zugang: `username` (eindeutig), Passwort-Hash, `role`, `is_active`, `settings` (JSON) |
| `players` | Profil: UUID, `name`, `user_id` (leer = Gast, Dart Bot oder Ghost, die beiden letzten erkennbar an der festen ID), `created_by`, `archived_at`, `merged_into_id` |
| `matches` | UUID, `mode`, `context`, `config` (JSON), `status`, `version`, `revision`, `lease_epoch`, `controller_device_id`, `controller_user_id`, `created_by`, `winner_side`, `summary` (JSON für Listen), `remote`, `waiting` (es fehlen Zusagen), `rematch_of` (Match, dessen Revanche es ist, ohne Fremdschlüssel), `ghost` (JSON, Legs des Ghosts, damit auch ein anderes Gerät die Eingabe übernehmen kann), Zeiten |
| `match_participants` | UUID, `match_id`, `player_id`, `side`, `position`, `consent` |
| `match_events` | `match_id`, `seq`, `event_id` (UUID), `type`, `payload` (JSON), `user_id`, `device_id`, Zeiten; `unique(match_id, seq)`, `unique(match_id, event_id)` |
| `match_messages` | Chat im Remote-Spiel: `match_id`, `message_id` (UUID), `player_id`, `user_id` (wer geschrieben hat, auch wenn das Profil später jemand anderem gehört), `text`, `created_at`; `unique(match_id, message_id)`. Ohne Fremdschlüssel wie `tournaments`, damit ältere Versionen ein Backup einspielen können |
| `match_visits` | eine Zeile je gültiger Aufnahme mit den Feldern von `VisitRecord` |
| `match_darts` | eine Zeile je einzeln erfasstem Dart: Code, Rest davor, Versuch, Treffer |
| `match_results` | eine Zeile je Teilnehmer: gewonnen, Legs, Sätze, Punkte, Darts |
| `tournaments` | UUID, `name`, `kind`, `config` (JSON), `data` (JSON: Teamnamen, Hin- und Rückspiel, Spiel um Platz 3, kampflose Siege), `league_id` und `season` (nur Liga), `created_by` |
| `tournament_players` | `tournament_id`, `player_id`, `entrant` (Platz in der Setzliste), `position` im Team. Verknüpft sind Matches über `matches.tournament_id` und `matches.fixture` |
| `equipment` | UUID, `user_id` und `player_id` (nur beide zusammen zeigen sie), `name`, `data` (JSON: Barrel, Shaft, Flight, Gewicht und `uses`, die Zeiträume in Gebrauch) |
| `invitations` | nur Hash des Tokens, Art, Rolle, Gastbezug, Ablauf, Nutzung |

Teams, Training und spätere Modi passen ohne Schemaänderung hinein: Seiten haben beliebig viele Mitglieder, `mode` und `config` sind offen, Projektionen enthalten nur, was erfasst wurde. Achievements werden wie die Statistik aus den gespielten Matches berechnet.

Migrationen sind nur erweiternd. Entfernt wird eine Spalte frühestens ein Release, nachdem kein Code sie mehr liest. Damit bleibt ein Code-Rollback um eine Version möglich.

## Sichtbarkeit

| Wer | darf |
|---|---|
| nicht angemeldet | Anmeldung, Einladung einlösen, Health-Check, mit Code die freigegebene Anzeige |
| Mitglied | Spielerliste, Statistiken und Rangliste der Profile mit `statsVisibility = members`, Matches mit eigener Beteiligung, Turniere mit eigener Teilnahme und alle Ergebnisse darin |
| Ersteller eines Matches | verwalten, Scorekeeper bestimmen |
| Ersteller und bestimmte Scorekeeper, im Remote-Spiel alle mitspielenden Konten | Punkte eingeben (jeweils ein Gerät), im Remote-Spiel Nachrichten schreiben |
| Ersteller eines Turniers | Begegnungen ohne Spiel entscheiden, Turnier löschen |
| Admin | Verwaltung, alle Matches und Turniere |

## Live-Stand

`GET /matches/{id}/changes` antwortet ohne Änderung mit 204 und liest dafür eine Zeile. Zuschauende Geräte fragen alle 2 Sekunden, nach einer Minute ohne Änderung alle 5, im Hintergrund gar nicht. Solange ein Remote-Match auf Zusagen wartet, jede Sekunde, und nach seinem Ende noch fünf Minuten alle 2, damit Revanche und „Zur Startseite“ alle mitnehmen. Das eingebende Gerät fragt nicht ab, sondern sendet.

Außerhalb eines Matches fragt die App mit `GET /pulse`, ob sich etwas geändert hat (`frontend/src/app/useLiveData.ts`, `App\Services\Pulse`). Die Antwort sind fünf Marken für Matches, Ergebnisse, Spieler, Turniere und das eigene Konto, gebildet aus den IDs und Revisionen der Matches und aus den wenigen Zeilen der übrigen Tabellen. Sie sagen nur, dass etwas anders ist als vorher, und nur über das, was die Person sehen darf: Ergebnisse privater Statistiken und fremde Anfragen zu Gästen verändern keine Marke. Erst dann lädt die App die betroffenen Listen neu. Die neuen Marken gelten erst, wenn das gelungen ist. Gefragt wird alle 1,5 Sekunden, nach zehn Minuten ohne Änderung alle 5, nach einem Fehler erst nach 15, sofort beim Wechsel der Ansicht und beim Zurückkehren in die App, im Hintergrund gar nicht. Eine Antwort kostet etwa 20 ms, gemessen mit der Demo-Datenbank. So ist eine Einladung im Mittel nach einer Sekunde da. Echte Push-Verbindungen gehen auf dem Webhosting nicht.

**Testdaten** (`App\Services\TestData`) sind gewöhnliche Matches und Turniere mit der Spalte `demo`. Sie laufen durch dieselbe Engine und zählen in den Statistiken, damit man diese ausprobieren kann. Solange es eines gibt, meldet `/me` das mit `demo`, und die App zeigt „Demo-Modus“, außer während eines laufenden Matches. Ein Ghost wirft nie erfundene Legs, denn das Match gegen ihn ist echt und behält sie. Gelöscht wird nach der Spalte, echte Matches bleiben. Erzeugt wird in Teilen, eine Anfrage je Teil, weil der Hoster lange Anfragen beendet.

Ein Gerät behält Kopien der Matches, die darauf geöffnet waren. Ändert sich die Marke der Matches, vergleicht es deren Revisionen (`POST /matches/revisions`), löscht die Kopien entfernter Matches und holt veraltete neu, laufende zuerst und höchstens zehn auf einmal. Den Rest holt es bei den nächsten Anfragen, ohne dass die Listen darauf warten. Nicht übertragene Eingaben und gerade geöffnete Matches bleiben unberührt.

## Große Datenmengen

Gemessen im Januar 2027 mit 5108 Matches, 186.000 Aufnahmen und 283.000 Darts, das sind bei zwei Matches am Tag rund sieben Jahre. MariaDB 10.11 mit einem Prozessorkern, PHP mit 128 MB Speicher. Auf dem Webhosting selbst ist nicht gemessen worden. Die Daten erzeugt `LOAD_MATCHES=5000 php artisan db:seed --class=LoadSeeder` nach dem DemoSeeder.

| Vorgang | Dauer | Speicher |
|---|---|---|
| Statistik eines Spielers, alle Zeiträume | 2 bis 3 s | 30 MB |
| Erfolge, Rangliste, Ghost-Auswahl | je unter 1 s | 36 MB |
| Matchliste, Spieler, Anmeldung | unter 0,1 s | 26 MB |
| Export als JSON (36 MB) oder CSV (16 MB) | 2,6 s, 1,6 s | 32 MB |
| Backup (18 MB) | 11 s | unter 128 MB |
| Backup wiederherstellen, in der App | 80 s, das Laden in Schritten von 8 s. Prüfen und Sichern am Anfang dauern je einige Sekunden am Stück | unter 128 MB |
| Spieler zurücksetzen | 3,5 s | 28 MB |
| Alles zurücksetzen, ohne das Backup davor | 22 s | 30 MB |
| `dartstats:rebuild-stats` | 1:50 min | unter 128 MB |

Der Export sortierte vorher für jede Seite alle Aufnahmen neu und brauchte fast drei Minuten. Die Aufnahmen und Darts eines Matches werden gesammelt geschrieben, nicht mehr einzeln. Zusätzliche Indizes für die Statistik brachten höchstens ein Viertel und blieben deshalb weg.
