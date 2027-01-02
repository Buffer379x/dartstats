# DartStats

Private, selbst betriebene PWA zum Erfassen von Dartspielen mit gemeinsamer Statistik. Läuft auf normalem PHP-Webhosting (Ziel: netcup Webhosting 1000), ohne Node.js, Docker oder Hintergrunddienste auf dem Server.

## Funktionsumfang

X01 (301 bis 901 und frei), Cricket in drei Varianten, Shanghai, Around the Clock, High Score, Halve-It, Baseball, Killer, vier Trainingsprogramme mit Rekorden, Dart Bot in zehn Stärken, Ghost aus den eigenen früheren Legs, 1 bis 8 Teilnehmer, Teams, Sätze und Legs, Quick und Detailed Scoring, Checkout-Vorschläge, Rückgängig und Korrektur, Offline-Spiel mit späterer Synchronisation, Live-Ansicht auf weiteren Geräten und dem Fernseher, Spielanleitung für jedes Spiel, Gastspieler, Match-Historie, Statistiken, Ranglisten, Turniere, Ligen mit Saisons, Remote-Spiel an verschiedenen Orten mit Chat, Verwaltung mit Backups, Testdaten und Updates auf Knopfdruck, Vorstellung für Neugierige unter `/about`. Was als Nächstes kommt, steht in der [Roadmap](docs/ROADMAP.md).

## Dokumentation

| Ich möchte … | Datei |
|---|---|
| DartStats zum ersten Mal installieren | [docs/DEPLOYMENT-NETCUP.md](docs/DEPLOYMENT-NETCUP.md) |
| eine neue Version einspielen oder zurückwechseln | [docs/UPDATE-GUIDE.md](docs/UPDATE-GUIDE.md) |
| Daten sichern oder wiederherstellen | [docs/BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md) |
| die Spielregeln und Kennzahlen nachlesen | [docs/GAME-RULES.md](docs/GAME-RULES.md) |
| den Aufbau verstehen | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/API.md](docs/API.md), [docs/FRONTEND.md](docs/FRONTEND.md), [docs/DESIGN.md](docs/DESIGN.md) |

## Entwicklung

Voraussetzungen: PHP ab 8.3 mit `pdo_sqlite` und `zip`, Composer, Node.js 24.

```sh
cd backend && composer install && cd ..
scripts/dev-backend.sh        # Demo-Datenbank anlegen, API auf Port 8000
cd frontend && npm ci && npm run dev   # App auf http://localhost:5173
```

Die Demo-Umgebung legt `ada` (Admin) und `ben` an, Passwort `dartstats-demo`. Demo-Daten lassen sich nur in der Umgebung `local` erzeugen.

| Prüfung | Befehl |
|---|---|
| Frontend | `npm run lint`, `npm run typecheck`, `npm test` in `frontend` |
| Backend | `vendor/bin/pint --test`, `vendor/bin/phpstan analyse`, `vendor/bin/phpunit` in `backend` |
| Browsertests | `npm run e2e` in `frontend` |
| Deployment-Skript | `scripts/test-deployment.sh` |
| Erstinstallation und Update in der App | `scripts/build-release.sh VERSION`, dann `scripts/test-installer.py VERSION` mit `DB_*` für eine leere MariaDB |
| Testvektoren nach Regeländerung | `npm run fixtures` in `frontend` |

Die Browsertests brauchen Chromium und WebKit (`npx playwright install chromium webkit`). Sie prüfen den Produktions-Build in simulierten iPhone-, iPad- und Desktop-Größen. Das ersetzt keinen Test auf echten Geräten. Wo WebKit nicht läuft, starten `scripts/dev-backend.sh` und `npx vite preview --port 4173` auf dem Rechner und die Tests im Container:

```sh
cd frontend && docker run --rm --network host --ipc=host -v "$PWD:/work" -w /work mcr.microsoft.com/playwright:v1.66.1-noble npx playwright test
```
