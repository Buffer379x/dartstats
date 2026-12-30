# DartStats Backend

Die [API](../docs/API.md) und die [Spielregeln](../docs/GAME-RULES.md) gelten für die Web-App und die Offline-Synchronisation. Für das aktuelle Lockfile wird PHP ab 8.4.1 benötigt.

## Betrieb

1. Nur `public/` über HTTPS ausliefern. Die SPA erwartet ihre Startdatei unter `resources/spa/index.html`.
2. `.env.example` nach `.env` kopieren. URL und Datenbankzugang setzen. Bei einer Neuinstallation einmal `php artisan key:generate` ausführen und den Schlüssel sichern. Er wird für die Offline-Schlüssel benötigt.
3. `php artisan dartstats:install` migriert die Datenbank und fragt die Zugangsdaten des ersten Administrators ab. Für spätere Releases `php artisan migrate --force` verwenden.
4. Ein Cronjob startet jede Minute `php artisan schedule:run` aus dem Backend-Verzeichnis. Die geplante Sicherung läuft um 02 Uhr UTC, die Bereinigung um 03 Uhr UTC. Web und CLI müssen auf dieselben Daten in `storage/` zugreifen. Wegen möglicher Pfadunterschiede bleibt der Konfigurationscache ausgeschaltet.

## Sicherung und Wiederherstellung

`php artisan dartstats:backup` erstellt eine ZIP-Datei in `storage/app/private/backups/`. `php artisan dartstats:backup-list` listet die Sicherungen auf. Die lokalen Archive enthalten die Zugangsdaten aus `.env`. Beim Web-Download entfällt dieser Eintrag. Auch das heruntergeladene Archiv enthält vertrauliche Daten wie Passwort-Hashes und Sitzungen.

`php artisan dartstats:restore DATEI` akzeptiert einen Archivnamen aus der Liste oder einen Dateipfad. Nur vertrauenswürdige Archive einspielen. Prüfsummen erkennen beschädigte Inhalte, garantieren aber keine Herkunft. Nach der Prüfung und einer eigenen Sicherung ersetzt der Befehl die Anwendungstabellen und Uploads. Die aktive `.env` bleibt erhalten. Bei einem Serverwechsel den bisherigen `APP_KEY` übernehmen.

`php artisan dartstats:rebuild-stats` baut die Statistik aus den Ereignissen auf. Mit `--match=UUID` wird nur ein Match neu berechnet.

## Entwicklung

`vendor/bin/phpunit` verwendet standardmäßig SQLite im Speicher. Für andere Datenbanken vor dem Start `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME` und `DB_PASSWORD` setzen. **Nur eine separate Testdatenbank verwenden.** Die Tests löschen Tabellen und prüfen die Wiederherstellung.

Weitere Prüfungen sind `vendor/bin/pint --test` und `vendor/bin/phpstan analyse --memory-limit=1G`.
