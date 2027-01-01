# Updates

## Kurzfassung

*Verwaltung → Softwareaktualisierung → Auf … aktualisieren*, Passwort eingeben, ein bis zwei Minuten warten. SSH und GitHub-Zugang sind dafür nicht nötig. Laufende Spiele auf den Geräten gehen weiter und werden danach übertragen.

Den Knopf gibt es ab Version 0.3.0 und nur, wenn DartStats mit der ZIP-Datei installiert wurde (`SWITCH_MODE=rename` in `dartstats/deploy.conf`).

## Einmalig von 0.1.0 oder 0.2.0

Diese Versionen haben den Knopf noch nicht. Ohne SSH geht es so:

1. In der App unter *Verwaltung → Backups* ein Backup erstellen und herunterladen.
2. `dartstats-install-VERSION.zip` (ab 0.3.0) im Dateimanager in denselben Ordner laden wie bei der Installation, also **neben** `httpdocs`.
3. Dort entpacken und vorhandene Dateien **ersetzen** lassen. Nichts vorher löschen. Zugangsdaten, Backups und Uploads liegen in `dartstats/shared` und sind nicht in der ZIP.
4. Eine Minute warten, dann die App öffnen. Sie passt die Datenbank an und lädt neu. Danach die ZIP-Datei löschen.

Während des Entpackens ist die App kurz nicht erreichbar. Auf diesem Weg gibt es kein automatisches Zurück, deshalb Schritt 1.

Das geht auch später, falls der Knopf einmal nicht funktioniert.

## Über GitHub oder SSH

Wer die Bereitstellung über GitHub eingerichtet hat: *Actions → Deploy → Run workflow*, Version eintragen (leer = neueste).

Von Hand: `dartstats-VERSION.tar.gz` und die zugehörige `.sha256`-Datei in den Ordner `dartstats` laden, dann per SSH:

```sh
bash dartstats/bin/dartstats-deploy update
```

Prüfen, ob die Webseite antwortet, musst du hier selbst: `bash dartstats/bin/dartstats-deploy check`. Die Paketdatei kann danach weg.

## Was dabei passiert

1. Das Release-Paket wird geladen, Signatur und Prüfsumme werden kontrolliert. Über GitHub oder SSH ist es nur die Prüfsumme.
2. Die App wechselt kurz in den Wartungsmodus, ein Backup (`pre-update`) entsteht.
3. Die neue Version kommt an ihren Platz, die Datenbank wird erweitert.
4. Antwortet die neue Version nicht richtig, wird automatisch zurückgewechselt.

Zugangsdaten, Backups und Uploads liegen in `shared/` und werden nicht angefasst.

Auf den Geräten erscheint „Neue Version verfügbar“. Die App lädt erst neu, wenn du es bestätigst, und nicht während einer angefangenen Aufnahme.

## Status in der App

*Verwaltung → Softwareaktualisierung* zeigt installierte und neueste Version, Änderungen und die letzten Bereitstellungen. Dafür fragt der Server GitHub, wenn ein Administrator die Seite öffnet, höchstens alle sechs Stunden. Übertragen werden keine Daten aus DartStats.

Für ein eigenes Repository in `dartstats/shared/.env` `GITHUB_REPOSITORY=name/repository` eintragen. Der Update-Knopf braucht dann auch einen eigenen Schlüssel in `backend/resources/update-key.pem` und ein öffentliches Repository.

## Wenn etwas hängt

| Zustand | Abhilfe |
|---|---|
| Update gescheitert, alte Version läuft | Nichts nötig. Der Grund steht im Deployment-Verlauf, Einzelheiten in `dartstats/shared/storage/logs/` oder im PHP-Fehlerprotokoll |
| Seite antwortet nur noch „DartStats …“ | Eine Minute warten, nach dem Wiederherstellen eines Backups bis zu einer Viertelstunde bei geöffneter Seite. Bleibt es dabei, die ZIP wie oben noch einmal entpacken |
| Fehler 404 und im Ordner `dartstats` fehlt `current` | Der Server wurde genau beim Tausch beendet. Im Dateimanager in `dartstats/releases` den Ordner der neuen Version nach `dartstats/current` verschieben |

## Zurückwechseln

Scheitert ein Update, geschieht das von selbst. Gefällt dir eine laufende Version nicht, geht es unter *Verwaltung → Softwareaktualisierung* mit *Zurück zu Version …* zur vorigen. Auch dabei entsteht zuerst ein Backup, und startet die ältere Version nicht, läuft die bisherige weiter. Danach auf jedem Gerät „Aktualisieren“ antippen. Mit dem Update-Knopf geht es jederzeit wieder vorwärts.

Der Knopf erscheint ab Version 0.10.0 und nur, wenn eine ältere Version noch auf dem Webspace liegt, nach einer Neuinstallation also nicht. In der älteren Version lassen sich unter Umständen keine Backups wiederherstellen, auch keine eigenen, weil sie die erweiterte Datenbank nicht kennt. Dafür zuerst wieder aktualisieren.

Über GitHub: *Actions → Rollback → Run workflow*. Ohne Angabe geht es zu der Version, die vor der aktiven lief. Gescheiterte Updates werden gelöscht und kommen dafür nicht in Frage. Die letzten drei Versionen liegen auf dem Server.

Der Rollback tauscht nur den Programmcode, die Datenbank bleibt. Das geht, weil Datenbankänderungen nur erweitern. Wo das einmal nicht möglich ist, verweigert das Skript den Rollback und verweist auf [BACKUP-RESTORE.md](BACKUP-RESTORE.md). Matches in einem Spielmodus, den die ältere Version nicht kennt, bleiben gespeichert, lassen sich dort aber nicht öffnen. Eine Version ohne Turniere lässt diese unberührt. Werden dort Gäste zusammengeführt, die an einem Turnier teilnehmen, passen ihre Matches nach dem nächsten Update nicht mehr zum Turnier. Die Matches selbst und die Statistik stimmen weiterhin.

Ohne GitHub geht es per SSH: `bash dartstats/bin/dartstats-deploy rollback`.

## Automatische Bereitstellung

Standardmäßig aus. Mit der Repository-Variable `AUTO_DEPLOY` = `true` wird jedes stabile Release nach erfolgreichen Tests sofort bereitgestellt.

## Neue Version veröffentlichen

1. In `CHANGELOG.md` einen Abschnitt `## [1.2.3] - JJJJ-MM-TT` anlegen. Ohne ihn bricht das Release ab.
2. Version nach SemVer wählen: Fehlerbehebung `1.2.4`, neue Funktion `1.3.0`, Bruch mit Altem `2.0.0`, Vorabversion `1.3.0-rc.1`.
3. Tag setzen:
   ```sh
   git tag -a v1.2.3 -m "DartStats 1.2.3"
   git push origin v1.2.3
   ```
4. Der Workflow *Release* testet, baut das Paket und veröffentlicht es. Auf dem Webspace landet es erst über den Knopf in der App oder mit *Deploy*.

Die Umgebung `release` auf GitHub enthält das Secret `RELEASE_SIGNING_KEY`. Es lässt sich dort nicht auslesen. Ging es verloren: neues Schlüsselpaar erzeugen, den öffentlichen Teil einchecken und das Secret ersetzen. Installationen mit dem alten Schlüssel brauchen dann einmal den Weg über die ZIP.

```sh
openssl ecparam -name prime256v1 -genkey -noout -out key.pem
openssl ec -in key.pem -pubout -out backend/resources/update-key.pem
gh secret set RELEASE_SIGNING_KEY --env release < key.pem && rm key.pem
```
