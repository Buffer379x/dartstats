# Installation auf netcup Webhosting 1000

Eine ZIP-Datei hochladen, eine Seite ausfüllen, fertig. Dafür braucht es weder SSH noch GitHub. Zeitbedarf etwa 20 Minuten, das meiste davon Klicken im Kundenbereich.

> **Stand:** Die Installation mit der ZIP-Datei läuft auf einem netcup-Webspace. Alle anderen Wege sind mit echten Paketen in einer nachgestellten Umgebung getestet.

## 1. Webspace vorbereiten

Im netcup-Kundenbereich (CCP) und im Webhosting Control Panel (WCP):

1. Subdomain anlegen, zum Beispiel `darts.example.de`.
2. SSL-Zertifikat (Let's Encrypt) ausstellen und die Umleitung von HTTP auf HTTPS einschalten.
3. PHP-Version **8.3 oder neuer** wählen, am besten die neueste angebotene. Fehlen neuere Versionen in der Auswahl, zuerst den Proxy-Modus unter *Hosting & DNS → Apache & nginx → nginx-Einstellungen* einschalten.
4. In den PHP-Einstellungen `open_basedir` auf die Variante **`{WEBSPACEROOT}…`** stellen.
5. Datenbank und Datenbankbenutzer anlegen, Server, Name, Benutzer und Passwort notieren. Eine vorhandene Datenbank geht auch: DartStats stellt allen Tabellen ein Präfix voran und fasst andere Tabellen nicht an.

## 2. Hochladen

1. `dartstats-install-VERSION.zip` im Dateimanager in den Hauptordner des Webspace laden, **neben** `httpdocs`, nicht hinein.
2. Dort entpacken. Es entsteht der Ordner `dartstats`. Die ZIP-Datei danach löschen.
3. Das Document Root der Subdomain auf `dartstats/current/public` setzen.

## 3. Einrichten

1. `https://darts.example.de` öffnen. Die Installationsseite erscheint. Fehlt eine Voraussetzung, steht dort, welche.
2. Im Dateimanager `dartstats/shared/setup-code.txt` öffnen und den Code auf der Seite eintragen. Er stellt sicher, dass niemand anderes die Seite benutzen kann.
3. Datenbank, Präfix und Administrator eintragen und *Installieren* wählen.

Danach löscht sich der Installer. Sobald `dartstats/shared/.env` existiert, ist er gesperrt. Bricht die Installation ab, wird nichts freigeschaltet, und sie lässt sich wiederholen.

**Wichtig:** Den Wert `APP_KEY` aus `dartstats/shared/.env` in einem Passwortmanager sichern. Geht er verloren, sind Offline-Daten auf den Geräten nicht mehr lesbar und alle müssen sich neu anmelden. Matches auf dem Server sind davon nicht betroffen.

Updates gibt es danach auf Knopfdruck in der App, siehe [UPDATE-GUIDE.md](UPDATE-GUIDE.md).

## 4. Cronjob

Der Tarif enthält einen Cronjob. Er erledigt tägliche Backups und das Aufräumen. Im WCP unter *Geplante Aufgaben* anlegen:

- Befehl: `/usr/local/php84/bin/php dartstats/current/artisan schedule:run` (bei PHP 8.3 `php83` statt `php84`, das gilt für alle Befehle in dieser Anleitung)
- Zeitplan: alle 5 Minuten, falls möglich, sonst **stündlich zur vollen Stunde**

Ohne Cronjob funktioniert alles andere weiter, es fehlen nur die automatischen Backups. Backups vor Updates entstehen immer.

## 5. Aufs iPhone und iPad

Adresse in Safari öffnen, *Teilen → Zum Home-Bildschirm*. Dort anmelden: Safari und die Home-Bildschirm-App haben getrennte Anmeldungen. Links für Mitspieler gibt es unter *Verwaltung → Einladungen*.

## Tabellenpräfix

Vorgabe ist `dartstats_`, erlaubt sind höchstens 16 Zeichen einschließlich des abschließenden `_`. Eigene Tabellen in derselben Datenbank dürfen nur nicht mit diesem Präfix beginnen. Updates, Backups und Wiederherstellung betreffen ausschließlich die Tabellen von DartStats. Ein Backup enthält deine übrigen Tabellen also auch nicht.

`DB_PREFIX` in der `.env` nach der Installation nicht einfach ändern, sonst findet DartStats seine Daten nicht mehr. Der Weg über ein Backup steht in [BACKUP-RESTORE.md](BACKUP-RESTORE.md#tabellenpräfix-ändern).

## Installation per SSH

Alternative, falls der Browser-Installer am Hosting scheitert, etwa weil PHP keine Verweise anlegen darf. Nach Schritt 2 im CCP den SSH-Zugang aktivieren, dann:

```sh
ssh BENUTZER@SERVER-IP
bash dartstats/bin/dartstats-deploy setup
```

Das Skript stellt dieselben Fragen, installiert, legt den Administrator an und nennt die restlichen Schritte. Es lässt sich beliebig oft wiederholen. Statt der ZIP-Datei genügen auch `dartstats-deploy` und `dartstats-VERSION.tar.gz` nebeneinander im Hauptordner, dann heißt der Befehl `bash dartstats-deploy setup`, und das Document Root wird zum Schluss gesetzt.

`bash dartstats/bin/dartstats-deploy check` prüft die Voraussetzungen und ob die Webseite antwortet.

## Updates über GitHub einrichten

Freiwillig und nur nötig, wenn Updates nicht über den Knopf in der App laufen sollen, etwa bei einer Installation per SSH. Dafür muss der SSH-Zugang aktiv sein.

Die Git-Funktion im Control Panel eignet sich nicht: Sie kopiert den Quellcode, DartStats braucht das gebaute Paket.

Auf dem eigenen Rechner ein Schlüsselpaar nur für diesen Zweck erzeugen, ohne Passphrase:

```sh
ssh-keygen -t ed25519 -f dartstats-deploy-key -C "github-actions-dartstats" -N ""
```

Den Inhalt von `dartstats-deploy-key.pub` auf dem Webspace in `~/.ssh/authorized_keys` eintragen, in **einer** Zeile und mit diesem Vorsatz:

```
command="bash dartstats/bin/dartstats-deploy gate",restrict ssh-ed25519 AAAA… github-actions-dartstats
```

Der Vorsatz beschränkt den Schlüssel auf Hochladen, Installieren, Rollback und Statusanzeige. Eine Shell lässt sich damit nicht öffnen. Test: `ssh -i dartstats-deploy-key BENUTZER@SERVER-IP status` zeigt die Versionen, `ssh -i dartstats-deploy-key BENUTZER@SERVER-IP ls` meldet „Nicht erlaubt“.

Den Fingerabdruck des Servers holen und mit dem vergleichen, den SSH bei der ersten Anmeldung gezeigt hat:

```sh
ssh-keyscan -t ed25519 SERVER-IP
```

Im GitHub-Repository unter *Settings → Environments* die Umgebung **`production`** anlegen. Empfohlen: dich selbst als *Required reviewer* eintragen (bei öffentlichen Repositories kostenlos, bei privaten je nach Tarif). Darin speichern:

| Art | Name | Inhalt |
|---|---|---|
| Secret | `DEPLOY_HOST` | IP-Adresse des Webservers |
| Secret | `DEPLOY_USER` | SSH-Benutzer |
| Secret | `DEPLOY_PORT` | nur, wenn nicht 22 |
| Secret | `DEPLOY_SSH_KEY` | Inhalt von `dartstats-deploy-key` (privater Schlüssel) |
| Secret | `DEPLOY_KNOWN_HOSTS` | Ausgabe von `ssh-keyscan` |
| Secret | `APP_URL` | `https://darts.example.de`. Als Secret, weil die Protokolle eines öffentlichen Repositorys für alle lesbar sind |

Danach beide Schlüsseldateien vom eigenen Rechner löschen.

Zeigt der Workflow *Deploy* danach einen Fehler, hilft die Meldung im Protokoll weiter. Dieselbe Version ein zweites Mal zu installieren, lehnt das Skript ab.

## So liegt DartStats auf dem Webspace

```
dartstats/
├── bin/dartstats-deploy     Skript für Installation, Update und Rollback
├── deploy.conf              PHP-Pfad und Umschaltart
├── current                  aktive Version, Document Root zeigt auf current/public
├── releases/                ältere Versionen für den Rollback
└── shared/                  bleibt bei jedem Update unverändert
    ├── .env                 Zugangsdaten und Schlüssel
    └── storage/             Backups, Uploads, Protokolle
```

Nur `current/public` ist aus dem Internet erreichbar. Nach einer Installation mit der ZIP-Datei ist `current` ein echter Ordner (`SWITCH_MODE=rename`), nach einer Installation mit dem einzelnen Paket ein Verweis nach `releases/` (`SWITCH_MODE=symlink`). Beides funktioniert gleich. Akzeptiert das Hosting keinen Verweis im Document Root (Fehler 403 oder 404), stellt `bash dartstats/bin/dartstats-deploy use-folder` um.

## Fehlersuche

| Problem | Nachsehen |
|---|---|
| `Kein Zugriff auf den Ordner über dem Document Root` | `open_basedir` (Schritt 1.4), sonst ZIP noch einmal vollständig entpacken |
| Datenbank `Fehlercode 1045` | Benutzer oder Passwort falsch |
| Datenbank `Fehlercode 2002` | Server falsch. Im WCP die interne Adresse der Datenbank verwenden |
| `PHP nicht gefunden` (SSH) | Pfad in `dartstats/deploy.conf` bei `PHP_BIN` eintragen. netcup nennt `/usr/local/php84/bin/php` |
| Fehler 500 | `dartstats/shared/storage/logs/`, dann `open_basedir` und PHP-Version |
| Leere Seite nach einem Update | App ganz schließen und neu öffnen |
| Anmeldung springt zurück | Seite über HTTPS öffnen, `APP_URL` in `.env` prüfen |
| „Es läuft bereits ein Deployment“ | War wirklich kein anderes aktiv: `rmdir dartstats/.deploy-lock` |
| App bleibt im Wartungsmodus | `/usr/local/php84/bin/php dartstats/current/artisan up` |
