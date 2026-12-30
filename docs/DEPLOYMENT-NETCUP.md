# Installation auf netcup Webhosting 1000

Diese Anleitung führt einmalig durch die Einrichtung. Danach genügt für jedes Update ein Klick, siehe [UPDATE-GUIDE.md](UPDATE-GUIDE.md). Zeitbedarf etwa eine Stunde, das meiste davon Klicken im Kundenbereich.

> **Stand:** Das Verfahren ist mit echten Paketen in einer nachgestellten Umgebung getestet, aber noch nicht auf einem netcup-Webspace. Schritt 4 prüft die Punkte, die netcup nicht dokumentiert.

## So liegt DartStats auf dem Webspace

```
dartstats/
├── bin/dartstats-deploy     Skript für Installation, Update und Rollback
├── deploy.conf              PHP-Pfad und Umschaltart
├── current → releases/…     aktive Version, Document Root zeigt auf current/public
├── releases/                die letzten drei Versionen
└── shared/                  bleibt bei jedem Update unverändert
    ├── .env                 Zugangsdaten und Schlüssel
    └── storage/             Backups, Uploads, Protokolle
```

Nur `current/public` ist aus dem Internet erreichbar.

## 1. Webspace vorbereiten

Im netcup-Kundenbereich (CCP) und im Webhosting Control Panel (WCP):

1. Subdomain anlegen, zum Beispiel `darts.example.de`. Das Document Root bleibt vorerst, wie es ist.
2. SSL-Zertifikat (Let's Encrypt) für die Subdomain ausstellen und die Umleitung von HTTP auf HTTPS einschalten.
3. PHP-Version **8.4** wählen. netcup verlangt dafür den Proxy-Modus unter *Hosting & DNS → Apache & nginx → nginx-Einstellungen*.
4. In den PHP-Einstellungen `open_basedir` auf die Variante **`{WEBSPACEROOT}…`** stellen. Mit der Variante `{DOCROOT}` startet DartStats nicht.
5. Datenbank und Datenbankbenutzer anlegen. Server, Name, Benutzer und Passwort notieren. Der Tarif enthält eine Datenbank. DartStats legt seine Tabellen ohne Präfix an, die Datenbank sollte also leer sein.
6. SSH-Zugang für den Hauptbenutzer aktivieren und ein Passwort setzen. Als Server dient die IP-Adresse des Webservers.

## 2. GitHub vorbereiten

1. Release erstellen, falls noch keins existiert, siehe [UPDATE-GUIDE.md](UPDATE-GUIDE.md#neue-version-veröffentlichen).
2. Unter *Releases* die Datei `dartstats-deploy` herunterladen.

## 3. Skript auf den Webspace legen

Datei `dartstats-deploy` über den Dateimanager oder SFTP in den Ordner `dartstats/bin/` hochladen (Ordner vorher anlegen, neben `httpdocs`, nicht darin). Dann per SSH anmelden:

```sh
ssh BENUTZER@SERVER-IP
bash dartstats/bin/dartstats-deploy setup
```

Das Skript fragt nach Adresse und Datenbank, erzeugt den geheimen Schlüssel und schreibt `shared/.env`. Eine vorhandene `.env` ändert es nie.

**Wichtig:** Den Wert `APP_KEY` aus `shared/.env` in einem Passwortmanager sichern. Geht er verloren, sind Offline-Daten auf den Geräten nicht mehr lesbar und alle müssen sich neu anmelden. Matches auf dem Server sind davon nicht betroffen.

## 4. Voraussetzungen prüfen

`setup` endet mit einer Prüfung, einzeln geht sie mit `bash dartstats/bin/dartstats-deploy check`. Typische Meldungen:

| Meldung | Lösung |
|---|---|
| `PHP nicht gefunden` | Richtigen Pfad in `dartstats/deploy.conf` bei `PHP_BIN` eintragen. netcup nennt `/usr/local/php84/bin/php` |
| `Datenbankverbindung (Fehlercode 1045)` | Benutzer oder Passwort falsch, in `shared/.env` korrigieren |
| `Datenbankverbindung (Fehlercode 2002)` | Server falsch. Im WCP die interne Adresse der Datenbank verwenden |
| `PHP-Erweiterung …` | Andere PHP-Version wählen oder netcup-Support fragen |
| `Symbolische Verweise` | In `deploy.conf` `SWITCH_MODE=rename` setzen |

Die ausgegebene Datenbankversion sollte MariaDB ab 10.6 oder MySQL ab 8.0 sein.

## 5. Schlüssel für GitHub Actions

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

Im GitHub-Repository unter *Settings → Environments* die Umgebung **`production`** anlegen. Empfohlen: dich selbst als *Required reviewer* eintragen (bei privaten Repositories je nach GitHub-Tarif verfügbar). Darin speichern:

| Art | Name | Inhalt |
|---|---|---|
| Secret | `DEPLOY_HOST` | IP-Adresse des Webservers |
| Secret | `DEPLOY_USER` | SSH-Benutzer |
| Secret | `DEPLOY_PORT` | nur, wenn nicht 22 |
| Secret | `DEPLOY_SSH_KEY` | Inhalt von `dartstats-deploy-key` (privater Schlüssel) |
| Secret | `DEPLOY_KNOWN_HOSTS` | Ausgabe von `ssh-keyscan` |
| Variable | `APP_URL` | `https://darts.example.de` |

Danach beide Schlüsseldateien vom eigenen Rechner löschen.

## 6. Erste Bereitstellung

1. GitHub: *Actions → Deploy → Run workflow*. Version leer lassen, dann wird das neueste Release genommen. Beim ersten Mal schlägt der Schritt „Verify the live version“ fehl, weil das Document Root noch nicht stimmt. Der folgende Rollback-Schritt meldet, dass es keine ältere Version gibt. Beides ist hier in Ordnung.
2. Im CCP das Document Root der Subdomain auf `dartstats/current/public` setzen.
3. `https://darts.example.de/api/v1/health` im Browser öffnen. Erwartet wird `{"status":"ok",…}`.

Zeigt der Server stattdessen einen 403- oder 404-Fehler, akzeptiert das Hosting vermutlich keinen Verweis im Document Root. Dann per SSH:

```sh
sed -i 's/^SWITCH_MODE=.*/SWITCH_MODE=rename/' dartstats/deploy.conf
ls -l dartstats                      # zeigt: current -> releases/VERSION
rm dartstats/current                 # entfernt nur den Verweis
```

und den Workflow noch einmal mit derselben Version starten. `current` ist danach ein echter Ordner.

## 7. Administrator anlegen

```sh
/usr/local/php84/bin/php dartstats/current/artisan dartstats:install
```

Der Befehl fragt Benutzername, Name und Passwort ab und funktioniert nur, solange es keinen Administrator gibt. Danach in der App anmelden und unter *Verwaltung → Einladungen* Links für Mitspieler erzeugen.

## 8. Cronjob

Der Tarif enthält einen Cronjob. Er erledigt tägliche Backups und das Aufräumen. Im WCP unter *Geplante Aufgaben* anlegen:

- Befehl: `/usr/local/php84/bin/php dartstats/current/artisan schedule:run`
- Zeitplan: alle 5 Minuten, falls möglich, sonst **stündlich zur vollen Stunde**

Ohne Cronjob funktioniert alles andere weiter, es fehlen nur die automatischen Backups. Backups vor Updates entstehen immer.

## 9. Aufs iPhone und iPad

Adresse in Safari öffnen, *Teilen → Zum Home-Bildschirm*. Dort anmelden: Safari und die Home-Bildschirm-App haben getrennte Anmeldungen.

## Fehlersuche

| Problem | Nachsehen |
|---|---|
| Fehler 500 | `dartstats/shared/storage/logs/`, dann `open_basedir` (Schritt 1.4) und PHP-Version |
| Leere Seite nach einem Update | App ganz schließen und neu öffnen |
| Anmeldung springt zurück | Seite über HTTPS öffnen, `APP_URL` in `.env` prüfen |
| „Es läuft bereits ein Deployment“ | War wirklich kein anderes aktiv: `rmdir dartstats/.deploy-lock` |
| App bleibt im Wartungsmodus | `/usr/local/php84/bin/php dartstats/current/artisan up` |
