# Roadmap

## Phase 1 – MVP

| Paket | Inhalt | Zuständig |
|---|---|---|
| 1 Grundlagen | Architektur, API-Vertrag, Regeln, Engine (TS), Testvektoren | Claude |
| 2 Backend | Migrationen, Engine (PHP), Konten, Gäste, Matches, Statistik, Backup, Verwaltung | Codex |
| 3 Client-Kern | API-Client, Offline-Speicher, Synchronisation, Live-Abfrage | Claude |
| 4 Oberfläche | Designsystem, Ansichten für iPhone, iPad, Desktop, Icon | Neon (Gemini) |
| 5 Betrieb | CI, Release-Paket, Deployment, Rollback, Doku | Claude |
| 6 Abnahme | unabhängiges Review, E2E-Tests, Sichtprüfung | Codex und Claude |

## Phase 2 – Performance und Training

Umgesetzt: Shanghai, Around the Clock, High Score, Halve-It, Baseball und Killer, die Trainingsprogramme Bob's 27, JDC Challenge, Checkout-Training und Zielübung, Rekorde je Spiel und Programm, Plätze ausspielen, direkter Vergleich zweier Spieler, Dart Bot, Ghost, Heatmap mit Trefferverteilung und Würfen aufs Doppel, Werte im Zeitverlauf, Trainingszeit. Damit ist die Phase abgeschlossen.

## Phase 3 – Community und Multiplayer

Umgesetzt: Anzeige für Zuschauer und Fernseher, Ranglisten, Turniere, Ligen mit Saisons, Remote-Spiel mit wechselndem Eingabegerät, Zusage der Mitspieler und Chat. Match-Codes und QR-Einladungen gab es bis 0.12.0, die Zusage in der App hat sie ersetzt.

## Phase 4 – Erweiterungen

Umgesetzt: Voice Caller, Smart Training, Equipment Tracker, Achievements mit Wochen- und Monatszielen.

Offen: Autodarts. Dafür braucht es ein Board zum Ausprobieren und einen Weg ohne fremde Server.

## Phase 5 – Betrieb und Feinschliff

Was ein Abgleich mit dem Projektauftrag und die offenen Punkte der früheren Phasen ergeben haben.

| Paket | Stand |
|---|---|
| Backup ohne SSH wiederherstellen | umgesetzt |
| Messung mit großen Datenmengen auf MariaDB, 128 MB Speicher | umgesetzt, Werte in ARCHITECTURE.md |
| Eigene Trainingsprogramme: eigene Liste von Zielen, speichern und benennen | umgesetzt |
| Bedienung ohne Maus und mit Screenreader: Board, Diagramme | umgesetzt |

## Phase 6 – Ohne SSH zurück, und nichts geht verloren

| Paket | Stand |
|---|---|
| Zur vorigen Version zurückkehren, in der App | umgesetzt |
| Offline gespielte Matches zwischen Gästen, die inzwischen zusammengeführt sind | umgesetzt |
| Nur eine Revanche im Remote-Spiel, auch wenn zwei gleichzeitig tippen | umgesetzt |
| Ansagen ohne Spielernamen | umgesetzt |
| „Alles zurücksetzen“ bemerkt auch neue Zuordnungswünsche und Namen | umgesetzt |

## Wünsche nach 0.10.0

| Paket | Stand |
|---|---|
| Wechsel zum Board und „Rückgängig“ lassen sich nicht mehr verwechseln, Zurückgenommenes lässt sich wieder eintragen | umgesetzt |
| Remote-Match ist leichter zu finden | umgesetzt |
| Spielanleitung für jedes Spiel und Trainingsprogramm | umgesetzt |
| Änderungen von anderen Geräten erscheinen von selbst | umgesetzt |
| Benutzername ändern | umgesetzt |

## Wünsche nach 0.12.0

| Paket | Stand |
|---|---|
| Remote-Match beginnt erst, wenn alle zugesagt haben, statt mit einem Einladungscode | umgesetzt |
| Chat im Remote-Match, mit Zahl der ungelesenen Nachrichten, gespeichert zum Match | umgesetzt |
| Aufnahmen auf Wunsch erst nach „Fertig“ eintragen | umgesetzt |
| Aufgenommene Stimmen für die Ansagen | in Arbeit |

## Wünsche nach 0.13.0

| Paket | Stand |
|---|---|
| Ein Dart behält beim Ändern seinen Platz | umgesetzt |
| Eingabe bestätigen als Voreinstellung | umgesetzt |
| Nach dem Remote-Match gehen alle gemeinsam zur Startseite oder in die Revanche | umgesetzt |
| Testdaten, Demo-Modus und Zurücksetzen in einem geschützten Bereich | umgesetzt |
| „Wie zuletzt“ füllt das neue Match aus, mit einstellbarer Frist | umgesetzt |
| Erklärungen hinter Fragezeichen, Kennzeichen für Gäste, einheitliche Ergebnisse | umgesetzt |
| Seite, die DartStats vorstellt | umgesetzt |
| Einladungen erscheinen schneller | umgesetzt |

Die App zeigt keine Platzhalter für fehlende Funktionen.
