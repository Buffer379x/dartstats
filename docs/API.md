# API v1

Basis: `/api/v1`. Datenformen stehen verbindlich in [`frontend/src/api/types.ts`](../frontend/src/api/types.ts). JSON in camelCase, Zeiten als ISO 8601 in UTC.

## Grundregeln

- Anmeldung über Session-Cookie (`HttpOnly`, `Secure`, `SameSite=Lax`), gleiche Domain wie die App. Kein Token im Browser.
- CSRF: Laravel setzt `XSRF-TOKEN`, der Client schickt ihn bei schreibenden Anfragen als `X-XSRF-TOKEN`.
- Alles außer den mit *öffentlich* markierten Endpunkten verlangt eine Anmeldung. Alle API-Antworten tragen `Cache-Control: no-store`.
- Fehler: `{ code, message, errors?, match? }`. Der Client übersetzt `code`.

| HTTP | Codes |
|---|---|
| 401 | `unauthenticated`, `invalid_credentials` |
| 403 | `forbidden`, `account_disabled`, `password_confirmation_required` |
| 404 | `not_found` |
| 409 | `version_conflict`, `lease_lost`, `id_conflict`, `match_closed`, `match_waiting`, `chat_full`, `fixture_closed`, `season_exists`, `equipment_full`, `username_taken`, `claim_conflict`, `update_unsupported`, `update_not_newer`, `update_running`, `rollback_unavailable`, `rematch_begun` |
| 419 | `csrf_mismatch` |
| 422 | `validation_failed` sowie alle Engine-Codes (`impossible_total`, `wrong_thrower`, …), `update_download_failed`, `update_invalid`, `update_failed` |
| 429 | `too_many_requests` |
| 503 | `maintenance` |

Nicht sichtbare Matches und Spieler antworten mit 404, nicht mit 403.

## Sitzung und Konto

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/health` | *öffentlich*. `{ status: 'ok'\|'error', version }`, 503 bei DB-Fehler oder offenen Migrationen |
| GET | `/session` | *öffentlich*. `Session`, ohne Anmeldung `user: null` |
| POST | `/login` | *öffentlich*. `{ username, password, remember }` → `Session` |
| POST | `/logout` | 204 |
| POST | `/links/inspect` | *öffentlich*. `{ token }` → `{ kind: 'register'\|'password_reset', guestName, expiresAt }`; ungültig → 404 |
| POST | `/register` | *öffentlich*. `{ token, username, name, password, locale }` → `Session` |
| POST | `/password-reset` | *öffentlich*. `{ token, password }` → 204 |
| PATCH | `/me` | `{ name?, settings? (Teilmenge) }` → `Me`. `settings.goals` ersetzt alle Ziele, je Zeitraum und Art höchstens eines. `settings.programs` ersetzt alle eigenen Trainingsprogramme, höchstens 20 mit verschiedenen Namen. Jede `config` muss sich allein spielen lassen, bei zufälligen Resten ist `targets` leer. `settings.confirmVisits` (`off`, `remote`, `always`) sagt, ob vollständige Aufnahmen erst nach einer Bestätigung zählen, voreingestellt `always`. `settings.lastSetupMinutes` (1 bis 1440, voreingestellt 60): so lange nach einem Match bietet die App dessen Aufstellung noch einmal an. `demo` in der Antwort: es gibt Testdaten |
| PUT | `/me/username` | `{ username, password }` → `Me`. Verlangt das aktuelle Passwort (401 `invalid_credentials`), Großbuchstaben werden klein gespeichert, 409 `username_taken`. Sitzungen laufen weiter |
| PUT | `/me/password` | `{ currentPassword, password }` → 204, beendet andere Sitzungen |
| POST | `/me/confirm-password` | `{ password }` → 204, gilt 10 Minuten |
| GET | `/pulse` | `Pulse`: je Bereich eine Marke ohne eigene Bedeutung. Eine andere als zuvor heißt, dass sich dort etwas geändert hat, was ich sehen darf |
| GET | `/me/ghosts` | `GhostRules[]`: eigene zu Ende gespielte Legs für den Ghost, je Regelsatz (höchstens 40, der zuletzt gespielte zuerst). `kinds` verweist auf Einträge in `legs`, `random` ist bei jeder Anfrage eine andere Auswahl. `total` zählt alle Legs dieser Regeln, auch die nicht mitgeschickten |
| GET | `/me/ghosts/legs` | `{ legs: GhostLegChoice[], total }`: alle eigenen Legs zum Auswählen, 30 auf einmal. `rules` ist `config` aus `/me/ghosts` als JSON, `sort` `recent` oder `best`, `offset` die Zahl der schon geladenen. `against` nennt die Gegner und gehört nicht in `CreateMatchRequest` |
| GET | `/me/last-match` | `LastMatch`: Regeln, Aufstellung und Ghost des zuletzt begonnenen eigenen Matches, 204 ohne eines. `playedAt` ist sein Ende oder die letzte Eingabe. Ohne Turniere, ohne Testdaten, ohne Training allein und ohne Matches, deren Teilnahme abgelehnt ist, also auch nach dem Zurücksetzen |
| GET | `/me/board` | eigene Anzeige für den Fernseher, `SharedBoard`, sonst 204. `matchId` nennt das Match, das sie gerade zeigt |
| POST | `/me/board` | `{ matchId }` → `SharedBoard`, verlangt `permissions.score`, im Remote-Spiel nur Ersteller, bestimmte Scorekeeper und Admins. Eine offene Anzeige behält Code und Ablauf und zeigt ab jetzt dieses Match |
| DELETE | `/me/board` | 204, der Code gilt sofort nicht mehr |
| GET | `/me/export?format=json\|csv` | eigene Daten als Datei; CSV enthält eine Zeile je Aufnahme. JSON enthält in `messages` auch die selbst geschriebenen Chat-Nachrichten, nicht die der anderen und nicht die eines früheren Kontos mit demselben Profil |

Einladungs- und Reset-Links haben dieselbe Form (`/join#token`); `/links/inspect` sagt, welche Art es ist. Das Token steht im URL-Fragment, damit sie nicht in Server-Logs landen.

## Spieler

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/players` | alle Spieler `Player[]`, ohne zusammengeführte und ohne Dart Bots und Ghost. `userId` ist bei Gästen `null` |
| POST | `/players` | Gast anlegen `{ id (UUID), name }` → `Player`; idempotent über `id`. Wurde der Gast inzwischen zusammengeführt, kommt das neue Profil zurück |
| PATCH | `/players/{id}` | Gast ändern `{ name?, archived? }`, nur mit `canManage` |
| GET | `/players/{id}/stats` | `PlayerStats`. Filter: `from`, `to` (ISO), `mode`, `context`, `opponent` (Player-ID), mit `equipment` ein eigenes Dart-Set, im eigenen Profil oder mit `opponent` gleich dem eigenen, sonst 404. `tz` (IANA-Name, sonst UTC) bestimmt die Tage in `trend` und `training.days`. Für alle Tage und Bestwerte zählt der Beginn des Matches. `programs` enthält je Spielmodus und Einstellung Bestwert, Durchschnitt und die letzten 30 Ergebnisse, für alle Modi außer X01 und Cricket. `opponents` zählt je Gegner Siege, dessen Siege (`lost`) und die Legs beider; hält ein Gegner seine Statistik privat, sind `lost` und `legsLost` für Dritte `null`. `trend` enthält je Tag neben jeder Quote ihre Grundlage (`darts`, `first9Darts`, `checkoutAttempts`), damit sich Tage zu Wochen und Monaten addieren lassen. `checkout.doubles[].darts` zählt, wo die Darts auf dieses Doppel landeten, nur bei Double Out, weil sonst offen ist, worauf gezielt wurde. `offTarget` sind Darts neben ein vorgegebenes Ziel, deren Feld niemand kennt; sie fehlen in `darts`. `records` nennt, wann Bestwerte erstmals erreicht wurden, `matchId` nur in der eigenen Statistik |
| GET | `/players/{id}/achievements` | `Achievement[]`: je Art der beste Wert und fünf Stufen mit dem Match, in dem sie erstmals erreicht wurden. Sichtbar wie die Statistik, `matchId` nur in den eigenen Erfolgen, bei Turniersiegen immer `null` |
| GET | `/rankings` | `RankingEntry[]`: die Kennzahlen aller Spieler mit Ergebnissen, berechnet wie in `PlayerStats`. Filter: `from`, `to`, `context`, `mode`. Ohne Plätze, die vergibt der Client je Kennzahl. Es fehlen archivierte Gäste und wer die eigene Statistik nur selbst sehen will; sich selbst sieht man immer |
| POST | `/players/{guestId}/merge` | `{ into }` → 204. Alle Teilnahmen des Gasts gehen an das Profil `into`, der Gast verschwindet. Beide mit `canManage`, Administratoren in jedes Profil. 409 `claim_conflict` wie unten. Will der Besitzer von `into` Matches bestätigen, warten die Teilnahmen auf seine Zustimmung |
| POST | `/players/{id}/reset` | 204. Allein oder nur gegen Dart Bot oder Ghost gespielte Matches werden gelöscht, in gemeinsamen wird die eigene Teilnahme abgelehnt, laufende bleiben. Eigenes Profil mit `{ password }`, bei jedem Mal (422 ohne, 401 `invalid_credentials`). Andere mit `canManage` oder als Administrator nach `/me/confirm-password` |
| GET | `/claims` | offene Zuordnungswünsche, die mich betreffen, `PlayerClaim[]` |
| POST | `/players/{guestId}/claims` | „Dieser Gast bin ich“ → `PlayerClaim` |
| POST | `/claims/{id}/approve` | durch Ersteller des Gasts oder Admin. 409 `claim_conflict`, wenn beide Profile im selben Match vorkommen |
| POST | `/claims/{id}/reject` | dito, oder Rückzug durch den Antragsteller |

## Matches

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/matches` | `Page<MatchListItem>`. Filter: `status`, `mode`, `context`, `from`, `to`, `opponent`, `cursor`, `counted=1` (mit `opponent`: nur Matches, denen beide zugestimmt haben). `revision` zeigt, welche von zwei Kopien neuer ist. `sides[].place` gibt es nur, wenn Plätze ausgespielt werden. `waiting` heißt, dass noch Zusagen fehlen; fehlt die eigene, nennt `invitedBy`, wer einlädt. `invited=1` liefert nur diese |
| POST | `/matches` | `CreateMatchRequest` → `MatchDetail`. Idempotent über `id`; gleiche `id` mit anderem Inhalt → 409 `id_conflict`. `config` je Modus steht in `engine/types.ts`. Auslosungen (Zahlen bei Killer, zufällige Reste) macht das Gerät vor dem Anlegen. Mit `remote: true` und mindestens zwei Konten in der Aufstellung bekommen alle mitspielenden Konten das Eingaberecht, ohne in `scorekeepers` zu stehen. Mit `invite: true` dazu wartet das Match, bis alle zugesagt haben, siehe „Einladungen“. Mit `rematchOf` ist es die Revanche eines Remote-Matches, das die fragende Person sieht und in dem dieselben Profile standen, sonst bleibt die Angabe ohne Wirkung. Davon gibt es nur eine, solange sie nicht abgebrochen oder gelöscht ist: Wer zu spät kommt, erhält 409 `rematch_begun` mit ihrer ID in `rematch`, sofern er sie sehen darf. Ebenso nennt sie das beendete Match in `rematch`, seine `revision` steigt dabei. `tournament`, `remote`, `invite` und `rematchOf` gehören nicht zum Inhalt im Sinn von `id_conflict`. `lobby` schicken nur Geräte mit einer App bis 0.12.0, es bleibt ohne Wirkung |
| POST | `/matches/revisions` | `{ ids }` (höchstens 500) → `{ [id]: revision }` der davon noch vorhandenen und sichtbaren. Damit erneuert ein Gerät veraltete Kopien und löscht die von entfernten Matches |
| POST | `/matches/known` | wie `/matches/revisions`, nur die IDs als Liste. Für Geräte, auf denen noch die App bis 0.10.0 läuft |
| GET | `/matches/{id}` | `MatchDetail` |
| GET | `/matches/{id}/changes?revision=R&version=V` | 204, wenn sich nichts geändert hat, sonst `MatchChanges` |
| POST | `/matches/{id}/events` | `AppendEventsRequest` → `MatchMeta` |
| POST | `/matches/{id}/claim` | `{ deviceId, version?, leaseEpoch? }` → `MatchDetail`; übernimmt die Eingabe und erhöht `leaseEpoch`. Mit `version` oder `leaseEpoch` nur, wenn das Match noch diesen Stand hat, sonst 409 `version_conflict` oder `lease_lost` mit `match`, und die Eingabe bleibt, wo sie ist |
| POST | `/matches/{id}/abort` | `{ deviceId, leaseEpoch }` → `MatchMeta`. Im Remote-Spiel nur Ersteller, bestimmte Scorekeeper und Admins. Solange Zusagen fehlen, von jedem ihrer Geräte |
| POST | `/matches/{id}/close` | `{ version }` → 204. Vom Ergebnis eines Remote-Matches zur Startseite: setzt `closed` in `MatchMeta`, und die anderen folgen. Nur beendet und bis eine Stunde danach. `version` ist das Ende, das man gesehen hat: passt es nicht mehr, ändert sich nichts. Wird das Ende zurückgenommen, fällt `closed` weg |
| DELETE | `/matches/{id}` | nur `manage` |
| PUT | `/matches/{id}/scorekeepers` | `{ userIds }` → `MatchMeta`, nur `manage` |
| PUT | `/matches/{id}/participation` | `{ consent: 'accepted'\|'declined' }` für das eigene Profil |
| GET | `/matches/{id}/messages?after=S` | `ChatMessage[]` nach der Nummer `seq` S, höchstens 200 auf einmal. Für alle, die das Match sehen dürfen |
| POST | `/matches/{id}/messages` | `{ id (UUID), text }` → `ChatMessage`, höchstens 500 Zeichen. Nur im Remote-Spiel und mit `permissions.score`, auch vor dem Beginn und nach dem Ende. Idempotent über `id`, 409 `chat_full` nach 2000 Nachrichten |

### Einladungen

Ein Match mit `remote` und `invite` beginnt mit `waiting: true`. Alle Konten außer dem eigenen haben dann `consent: 'pending'`, auch mit `consentMode: 'auto'`. Solange es wartet, antworten `events` und `claim` mit 409 `match_waiting`. Die letzte Zusage setzt `waiting` auf `false`, die erste Absage bricht das Match ab. War es eine Revanche, lässt sie sich danach neu anlegen. Wer eingeladen hat, zieht die Einladung mit `abort` zurück. Gäste werden nicht gefragt. Kommt ein Gast währenddessen zu einem Konto, muss auch dieses zusagen. Wird ein beteiligtes Konto gelöscht, ist das Match abgebrochen. Ohne `invite` beginnt das Match sofort, so wie bei Geräten mit einer App bis 0.12.0.

`confirm` je Mitglied in `MatchMeta` sagt, ob dieser Spieler seine Aufnahmen in diesem Match bestätigen will (`confirmVisits`). Der Server prüft das nicht, es ist eine Frage der Eingabe.

### Eingaben anhängen

In einer Transaktion mit Zeilensperre auf das Match, in dieser Reihenfolge:

1. Berechtigung prüfen (`permissions.score`).
2. Bereits gespeicherte Ereignis-IDs dieses Matches am Anfang der Liste überspringen. Sind alle bekannt, folgt sofort die Erfolgsantwort (Wiederholung nach Verbindungsabbruch). Dieselbe ID mit anderem Inhalt → `id_conflict`.
3. `leaseEpoch` und `deviceId` müssen aktuell sein, sonst `lease_lost`.
4. Höchstens 500 Ereignisse je Anfrage. `baseVersion` plus Zahl der übersprungenen Ereignisse muss `version` entsprechen, sonst `version_conflict`.
5. Match abgebrochen → `match_closed`. Bei beendeten Matches muss die erste neue Eingabe `undo` oder `amend` sein, höchstens 24 Stunden nach dem Ende (Admin: immer).
6. Alle Ereignisse mit der Engine nachspielen. Ein Fehler verwirft den ganzen Stapel mit 422.
   `stop` beendet ein Match, in dem Plätze ausgespielt werden, sobald der erste vergeben ist.
7. Speichern, `version` und `revision` erhöhen, bei Statuswechsel Statistik-Projektion neu aufbauen oder entfernen.

Dart Bots haben feste Player-IDs `b0700000-0000-4000-8000-0000000000NN`, NN = Stärke 01 bis 10, und als Teilnehmer `type: 'bot'`. Der Server legt ihr Profil mit dem ersten Match an. Ein Match mit Bot braucht `context: 'training'` und mindestens eine andere Person, sonst 422. Alle Endpunkte unter `/players/{id}` antworten für Bots mit 404.

Der Ghost hat die feste Player-ID `b0700000-0000-4000-8000-000000000099`, für ihn gilt dasselbe. Dazu braucht `CreateMatchRequest` genau dann `ghost`, wenn er mitspielt: `{ kind, legs }` mit 1 bis 10 Legs aus `/me/ghosts` oder `/me/ghosts/legs`, bei von Hand gewählten mit `kind: 'chosen'`. Jedes muss mit den Regeln des Matches genau bis zum Ende spielbar sein, der Ghost steht allein auf einer Seite, sonst 422. Ob die Legs wirklich so geworfen wurden, prüft der Server nicht. `ghost` steht nur in `MatchDetail`, nicht in `MatchMeta` und Listen. Wer das Match sehen darf, sieht auch diese Legs.

Zeiten aus der Zukunft (vorgehende Geräteuhr) werden auf die Serverzeit gesetzt. Wurde ein Gast inzwischen zusammengeführt, wird das neue Profil eingetragen. Stünde es dadurch zweimal im Match, zählt es nur einmal: Der andere Teilnehmer bleibt das alte Gastprofil, mit `consent: 'declined'`.

## Codes

Codes stehen in der Cache-Tabelle, laufen von selbst ab und gehören in kein Backup. Groß- und Kleinschreibung, Leerzeichen und Bindestriche sind egal. Sie enthalten keine Zeichen, die sich verwechseln lassen (0, O, 1, I, L). Mit dem Konto, das sie erzeugt hat, werden auch sie ungültig.

| Methode | Pfad | Zweck |
|---|---|---|
| POST | `/boards/view` | *öffentlich*. `{ code, match?, revision?, version? }` → `BoardView`, 204 ohne Änderung. Der Code steht im Body, damit er nicht in Server-Logs landet |

`BoardView` zeigt das freigegebene Match, danach jedes, das dieselbe Person nach der Freigabe beginnt, höchstens 24 Stunden lang. Früher begonnene erscheinen nie von selbst. Abgebrochene Matches fehlen. Enthalten sind nur Namen, Regeln und Eingaben, keine Konten und keine Player-IDs. Nach 20 falschen Codes in einer Minute antwortet der Server dieser IP-Adresse mit 429.

## Turniere

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/tournaments` | `TournamentSummary[]`, die neuesten 50: eigene und die mit eigener Teilnahme, für Admins alle. Eine Liga erscheint mit ihrer neuesten Saison |
| POST | `/tournaments` | `CreateTournamentRequest` → `Tournament`. Idempotent über `id`. K.-o. bis 32, Liga bis 16 Teilnehmer, alle gleich groß (1 bis 4 Spieler), X01 oder Cricket, kein Dart Bot und kein Ghost. Mit `previous` (ID der bisher neuesten Saison, nur mit `canManage`) beginnt deren Liga eine neue Saison, 409 `season_exists`, wenn es schon eine neuere gibt |
| GET | `/tournaments/{id}` | `Tournament` mit allen Runden, bei einer Liga auch der Tabelle |
| GET | `/tournaments/{id}/seasons` | `League`: alle Saisons der Liga, die neueste zuerst, und die Gesamttabelle. 404 bei K.-o. |
| PUT | `/tournaments/{id}/walkovers/{fixture}` | `{ winner: 0\|1\|null, entrants }` → `Tournament`, nur `canManage`. Entscheidet eine Begegnung ohne Match, `null` nimmt das zurück. `entrants` ist die Paarung, die auf dem Bildschirm stand, und nur für sie gilt die Entscheidung. 409 `fixture_closed`, sobald es ein Match gibt, eine andere Paarung feststeht oder noch keine |
| DELETE | `/tournaments/{id}` | nur `canManage`. Die Matches bleiben und gehören danach zu keinem Turnier |

Das Match zu einer Begegnung entsteht mit `POST /matches` und dem Feld `tournament: { id, fixture }`. Beginnen darf es, wer in diesem Turnier oder dieser Saison mitspielt oder es angelegt hat, dazu Admins. Wer nur in einer anderen Saison dabei war, sieht zu. Regeln und Spieler müssen übereinstimmen, die Reihenfolge der Seiten ist frei. Passt es nicht mehr, weil ein anderes Gerät schneller war oder sich ein Ergebnis geändert hat, entsteht trotzdem ein gewöhnliches Match, mit `tournament: null` in der Antwort. So geht kein offline gespieltes Match verloren. Ein abgebrochenes Match gibt die Begegnung wieder frei.

Ergebnisse sehen alle im Turnier. `match.id` ist `null`, wenn die fragende Person das Match selbst nicht sehen darf. Umgekehrt ist `tournament` in einem Match `null` für alle, die das Turnier nicht sehen.

## Ausrüstung

Nur die eigene. Jede Antwort ist die ganze Liste `Equipment[]`, weil eine Änderung die Zeiträume der anderen verschieben kann.

| Methode | Pfad | Inhalt |
|---|---|---|
| GET | `/equipment` | Dart-Sets mit Zeiträumen und Vergleichswerten |
| PUT | `/equipment/{id}` | `EquipmentInput`; legt an oder ändert, `id` vergibt das Gerät. 409 `equipment_full` ab 50, `id_conflict` bei fremder `id` |
| PUT | `/equipment/active` | `{ id, from, active }`. Ab `from` ist dieses Dart-Set in Gebrauch, spätere Angaben zu allen entfallen. Ist es schon in Gebrauch, wird der Beginn berichtigt, und das vorige galt bis dahin. Mit `active: false` ist es ab `from` nicht mehr in Gebrauch, die anderen bleiben, wie sie sind. 409 `equipment_full` nach 200 Zeiträumen |
| DELETE | `/equipment/{id}` | Die Matches bleiben |

Zu einem Dart-Set gehört ein Match, das in einem seiner Zeiträume begonnen hat.

## Verwaltung (nur `admin`)

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/admin/users` | `AdminUser[]` |
| PATCH | `/admin/users/{id}` | `{ role?, active? }`; der letzte aktive Admin bleibt geschützt |
| POST | `/admin/users/{id}/reset-link` | `CreatedLink` |
| DELETE | `/admin/users/{id}` | löscht den Zugang, das Spielerprofil bleibt als Gast |
| GET/PUT | `/admin/settings` | `AdminSettings`. Beim Speichern genügen die Felder, die sich ändern, die Antwort enthält alle |
| GET | `/admin/updates` | `UpdateStatus` aus dem Zwischenspeicher |
| POST | `/admin/updates/check` | fragt GitHub neu ab → `UpdateStatus` |
| POST | `/admin/updates/install` | `{ version }` → 202, sobald das Paket geprüft ist. Danach kurz 503; ob es geklappt hat, zeigen `/health` und `deployments` |
| POST | `/admin/updates/rollback` | `{ version }` → 202. Zurück zu der Version, die `UpdateStatus.previous` nennt, jede andere ergibt 409 `rollback_unavailable`. Ablauf wie beim Update, ohne Download |
| GET | `/admin/test-data` | `TestData`: Anzahl der erfundenen Matches und Turniere |
| POST | `/admin/test-data` | `{ part: 'matches'\|'knockout'\|'league', name? }` → `TestData`. Ein Teil je Anfrage: acht Matches oder ein Turnier, dafür ist `name` nötig |
| DELETE | `/admin/test-data` | 204. Löscht nur Erfundenes. Echte Matches aus einem erfundenen Turnier bleiben |
| POST | `/admin/reset` | `{ guests, accounts? }` → 204. Backup `pre-reset`, danach werden alle Matches gelöscht, mit `guests: true` auch alle Profile ohne Konto, mit `accounts: true` zusätzlich alle Konten außer dem eigenen. 409 `data_changed`, wenn währenddessen gespielt wurde; dann ist nichts gelöscht |
| GET/POST | `/admin/backups` | Liste `BackupInfo[]` / Sicherung jetzt erstellen |
| POST | `/admin/restore-code` | legt einen Code in einer Datei auf dem Webspace ab, gültig eine Stunde → `{ file }` |
| POST | `/admin/backups/{name}/restore` | `{ code }` → 202, sobald das Backup geprüft ist. 422 `restore_code_wrong`, `backup_invalid`, 409 `update_running`; dann ist nichts verändert. Danach antwortet alles mit 503 `maintenance`, und jeder Aufruf erledigt einen Teil der Arbeit, bis `/health` wieder 200 liefert. Alle sind dann abgemeldet |
| GET | `/admin/restore` | `RestoreResult`: wie die letzte Wiederherstellung aus der App ausging, sonst 204 |
| GET | `/admin/backups/{name}/download` | ZIP ohne `.env` |
| DELETE | `/admin/backups/{name}` | 204 |

Rollenwechsel, Löschen, Zusammenführen, Zurücksetzen anderer, Testdaten, Wiederherstellen, Reset-Links, Updates und Backup-Downloads verlangen eine bestätigte Passworteingabe (`/me/confirm-password`), sonst 403 `password_confirmation_required`.

Einladungen: `GET/POST /invitations`, `DELETE /invitations/{id}`. POST `{ role?, guestPlayerId?, expiresInDays? }` → `CreatedLink`. Mitglieder dürfen einladen, wenn `membersMayInvite` gesetzt ist, aber nur mit Rolle `user` und nur für eigene Gäste.
