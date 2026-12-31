# Backup und Wiederherstellung

## Was gesichert wird

Jedes Backup ist eine ZIP-Datei in `dartstats/shared/storage/app/private/backups/`:

| Inhalt | Zweck |
|---|---|
| `manifest.json` | Version, Datenbankstand, Zeilenzahlen, Prüfsummen |
| `*.jsonl` | eine Datei je Tabelle, unabhängig von MariaDB, MySQL oder SQLite |
| `files/` | hochgeladene Dateien |
| `config/env` | Kopie der `.env` mit Zugangsdaten |

Beim Download über die App fehlt `config/env`, damit keine Zugangsdaten auf privaten Rechnern landen.

## Wann gesichert wird

- vor jedem Update und Rollback (`pre-update`), immer
- vor jeder Wiederherstellung (`pre-restore`), immer
- vor *Alles zurücksetzen* (`pre-reset`), immer. Scheitert es oder wird währenddessen gespielt, wird nichts gelöscht
- täglich (`scheduled`), wenn der Cronjob eingerichtet und die Option in der Verwaltung aktiv ist
- auf Knopfdruck: *Verwaltung → Backups*

Alte Backups werden nach der eingestellten Frist gelöscht.

**Backups auf demselben Webspace schützen nicht vor dessen Verlust.** Lade regelmäßig eins herunter. Die eigenen Sicherungen von netcup sind laut Anbieter freiwillig, die Wiederherstellung kostet Geld.

## Wiederherstellen

Nur per SSH, damit ein gekapertes Admin-Konto keine Daten ersetzen kann. Alle Daten seit dem Backup gehen verloren, vorher entsteht aber automatisch ein `pre-restore`-Backup.

Bei PHP 8.3 in den Befehlen `php83` statt `php84` schreiben.

```sh
cd dartstats/current
/usr/local/php84/bin/php artisan dartstats:backup-list
/usr/local/php84/bin/php -d memory_limit=512M artisan dartstats:restore DATEINAME.zip
```

Der Befehl prüft zuerst alle Prüfsummen und fragt dann nach. Er ändert nie die `.env`. Ein Backup einer neueren DartStats-Version wird abgelehnt: erst DartStats aktualisieren, dann wiederherstellen.

Backups enthalten Passwort-Hashes, aber keine Anmeldesitzungen. Nach einer Wiederherstellung melden sich alle neu an; offene Einladungs- und Reset-Links aus dem Backup sind ungültig und müssen neu erstellt werden.

## Umzug auf einen anderen Server

1. Letztes Backup erstellen und die vollständige ZIP-Datei per SFTP holen.
2. Auf dem neuen Server DartStats nach [DEPLOYMENT-NETCUP.md](DEPLOYMENT-NETCUP.md) installieren. Der dort angelegte Administrator wird beim Wiederherstellen durch die Konten aus dem Backup ersetzt.
3. `APP_KEY` aus `config/env` in die neue `shared/.env` übernehmen, die Datenbankzugänge nicht.
4. Backup in `shared/storage/app/private/backups/` legen und wiederherstellen.

## Tabellenpräfix ändern

Backups sind vom Präfix unabhängig. Deshalb geht der Wechsel über eine Sicherung, im Ordner `dartstats/current`:

```sh
/usr/local/php84/bin/php artisan down
/usr/local/php84/bin/php artisan dartstats:backup
# jetzt DB_PREFIX in dartstats/shared/.env ändern (höchstens 16 Zeichen, mit _ am Ende)
/usr/local/php84/bin/php artisan dartstats:tables
/usr/local/php84/bin/php -d memory_limit=512M artisan dartstats:restore DATEINAME.zip
```

Meldet `dartstats:tables` fremde Tabellen mit diesem Präfix, ein anderes wählen. Beide Befehle verändern dann nichts.

Die alten Tabellen bleiben liegen, bis du sie von Hand löschst.

## Andere Tabellen in derselben Datenbank

Backup und Wiederherstellung betreffen nur die Tabellen von DartStats. Eigene Tabellen musst du selbst sichern.

## Wiederherstellung üben

Einmal im Halbjahr ein Backup herunterladen und auf einem Entwicklungsrechner einspielen (README, Abschnitt Entwicklung). Die Testreihe des Backends spielt Backup und Wiederherstellung bei jedem Lauf durch, einschließlich beschädigter Dateien.

## Eigene Daten exportieren

Jeder kann unter *Profil* die eigenen Daten als JSON (vollständig) oder CSV (eine Zeile je Aufnahme) herunterladen.
