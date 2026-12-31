# Hinweise für Entwicklungsagenten

DartStats ist eine private Dart-Scoring-PWA: Laravel in `backend/`, React in `frontend/`, Ziel ist netcup-Webhosting ohne Dauerprozesse. Vor Änderungen lesen: `docs/ARCHITECTURE.md`, bei Spiellogik `docs/GAME-RULES.md`, bei der Schnittstelle `docs/API.md`.

## Regeln

- Der Name ist immer `DartStats`, ohne Untertitel oder Slogan.
- Spielregeln gibt es zweimal: `frontend/src/engine` und `backend/app/Game`. Immer beide ändern, `docs/GAME-RULES.md` anpassen, `npm run fixtures` ausführen, beide Testreihen laufen lassen.
- `frontend/src/api/types.ts` ist der API-Vertrag. Änderungen gehören in denselben Commit wie Backend und `docs/API.md`.
- Nicht erfasste Werte sind `null`, nie 0. Aus einer Summe werden keine einzelnen Darts abgeleitet.
- Match-Eingaben werden nur angehängt. Statistiktabellen sind Projektionen und müssen sich mit `dartstats:rebuild-stats` neu aufbauen lassen.
- Migrationen sind nur erweiternd. Wenn älterer Code mit dem neuen Schema nicht mehr läuft, muss `backend/database/rollback-floor` angehoben werden.
- Alle Tabellen tragen `DB_PREFIX`. Rohes SQL nennt deshalb weder Tabellen noch Aliase, automatische Indexnamen bleiben ohne Präfix unter 49 Zeichen. In der Datenbank können fremde Tabellen liegen: nie die ganze Datenbank leeren.
- `deploy/install.php` gehört nur in die Installations-ZIP und muss gesperrt sein, sobald `shared/.env` existiert.
- `App\Services\ReleaseSwitch` läuft vor dem Framework und während des Ordnerwechsels. Dort keine anderen Klassen benutzen. Der Update-Knopf installiert nur signierte Pakete, daran nichts lockern.
- Kein herstellerspezifisches SQL. Tests laufen gegen SQLite, MariaDB und MySQL.
- Keine absoluten Pfade speichern, kein `config:cache`: SSH und Webserver können verschiedene Pfade sehen.
- UI-Texte nur über `frontend/src/i18n`, Deutsch und Englisch immer gemeinsam. Der Server liefert Codes, keine Texte.
- Farben, Abstände und Schriftgrößen nur über `frontend/src/ui/tokens.css`. Vor Änderungen an der Oberfläche `docs/DESIGN.md` lesen.
- Keine externen Dienste, Schriften oder Skripte zur Laufzeit, keine Telemetrie.
- Keine Zugangsdaten im Repository. Deployments, Releases und Tags nur nach ausdrücklicher Freigabe.
- Codekommentare auf Englisch, Dokumentation auf Deutsch.

## Vor dem Abschluss

Die Prüfungen aus `README.md`, Abschnitt Entwicklung. Nicht ausgeführte Tests werden als nicht ausgeführt gemeldet, Browser-Simulation nicht als Gerätetest.

## Aufteilung

Claude: Architektur, Verträge, Client-Kern, Betrieb, Integration, Abnahme. Neon (Gemini): Oberfläche. Codex: Backend, Tests, unabhängige Reviews. Parallele Arbeit nur in getrennten Worktrees.
