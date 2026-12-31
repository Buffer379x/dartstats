# Updates

## Kurzfassung

GitHub → *Actions* → *Deploy* → *Run workflow* → Version eintragen (leer = neueste) → starten. Nach ein bis zwei Minuten läuft die neue Version. Laufende Spiele auf den Geräten gehen weiter und werden danach übertragen.

## Ohne GitHub

`dartstats-VERSION.tar.gz` (nicht die Installations-ZIP) und die zugehörige `.sha256`-Datei im Dateimanager in den Ordner `dartstats` laden, dann per SSH:

```sh
bash dartstats/bin/dartstats-deploy update
```

Das Skript nimmt das neueste Paket, legt ein Backup an und schaltet um, genau wie bei GitHub. Scheitert ein Schritt, bleibt die alte Version aktiv. Prüfen, ob die Webseite antwortet, musst du hier selbst: `bash dartstats/bin/dartstats-deploy check`. Die Paketdatei kann danach weg.

## Was dabei passiert

1. Das geprüfte Release-Paket wird geladen und seine Prüfsumme kontrolliert.
2. Es geht verschlüsselt per SSH auf den Webspace und wird dort noch einmal geprüft.
3. Die App wechselt kurz in den Wartungsmodus, ein Backup (`pre-update`) entsteht.
4. Die Datenbank wird erweitert, dann wird auf die neue Version umgeschaltet.
5. GitHub fragt die laufende Version ab. Antwortet sie nicht richtig, wird automatisch zurückgewechselt.

Schlägt Schritt 3 oder 4 fehl, bleibt die alte Version aktiv. Zugangsdaten, Backups und Uploads liegen in `shared/` und werden nicht angefasst.

Auf den Geräten erscheint „Neue Version verfügbar“. Die App lädt erst neu, wenn du es bestätigst, und nicht während einer angefangenen Aufnahme.

## Status in der App

*Verwaltung → Softwareaktualisierung* zeigt installierte und neueste Version, Änderungen und die letzten Bereitstellungen. Für den Vergleich mit GitHub in `dartstats/shared/.env` eintragen:

```
GITHUB_REPOSITORY=Buffer379x/dartstats
```

Mehr braucht es nicht, solange das Repository öffentlich ist. Nur bei einem privaten kommt `GITHUB_TOKEN=…` dazu: *GitHub → Settings → Developer settings → Fine-grained tokens*, nur dieses Repository, Berechtigungen **Contents: Read** und **Actions: Read**, sonst nichts. Es bleibt auf dem Server.

Ein Deployment lässt sich aus der App bewusst nicht starten. Dafür müsste ein Token mit Schreibrechten auf dem Webspace liegen (Begründung in [ARCHITECTURE.md](ARCHITECTURE.md), Entscheidung 10).

## Zurückwechseln

*Actions → Rollback → Run workflow*. Ohne Angabe geht es zu der Version, die vor der aktiven lief. Gescheiterte Updates werden gelöscht und kommen dafür nicht in Frage. Die letzten drei Versionen liegen auf dem Server.

Der Rollback tauscht nur den Programmcode, die Datenbank bleibt. Das geht, weil Datenbankänderungen nur erweitern. Wo das einmal nicht möglich ist, verweigert das Skript den Rollback und verweist auf [BACKUP-RESTORE.md](BACKUP-RESTORE.md).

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
4. Der Workflow *Release* testet, baut das Paket und veröffentlicht es. Bereitgestellt wird es erst mit *Deploy*.
