# Frontend

React 19, TypeScript, Vite. Reines CSS mit Design-Tokens, keine UI-Bibliothek. Gestaltungsregeln: [DESIGN.md](DESIGN.md).

| Ordner | Inhalt |
|---|---|
| `src/engine` | Spielregeln, Checkout-Vorschläge, Match-Zusammenfassung. Rein, ohne React |
| `src/api` | Vertrag (`types.ts`), HTTP-Client, Endpunkte |
| `src/offline` | verschlüsselter Speicher (`vault.ts`), Gerätekennung |
| `src/match` | laufendes Match: lokaler Stand, Upload, Live-Abfrage |
| `src/caller` | Ansagen: `calls.ts` sagt, was zu hören ist, `recorded.ts` spielt die Aufnahmen aus `packs`, `voice.ts` spricht mit der Stimme des Geräts |
| `src/training` | Trainingsempfehlungen aus der Statistik |
| `src/app` | Sitzung, Spielerliste, PWA-Update, Shell und Routen |
| `src/i18n` | `de.json`, `en.json`, gleiche Schlüssel in beiden |
| `src/ui` | Designsystem: Tokens, Grundkomponenten, Diagramme, Dartboard |
| `src/screens` | Ansichten |

## Bausteine für Ansichten

| Aufgabe | Verwenden |
|---|---|
| Anmeldestatus | `useSession()`: `state`, `accept`, `signOut`, `unsyncedMatches`, `setMe` |
| eigenes Konto | `useMe()` hinter der Anmeldung |
| Spieler, Gäste | `usePlayers()`, `useCreateGuest()`: beide funktionieren offline |
| Match beginnen | `startMatch({ me, config, context, sides, ghost?, tournament?, remote? })` → ID, danach zur Match-Ansicht |
| Auslosen (Killer, zufällige Reste) | macht `startMatch()`, zum Prüfen einer Aufstellung vorher `drawn(config, sideCount)` |
| Match anzeigen | `useMatch(id, me)` → `view` und `session`; Ansicht mit `key={id}` einbinden |
| Dart Bot | `botPlayer(stärke)`, `botLevel(playerId)`, `botsIn(match)`, `botVisit(meta, events, state, stärke)`; nicht in `usePlayers()` |
| Ghost | `useGhosts()` (offline der zuletzt geladene Stand), `ghostRules(alle, config)`, `ghostOf(regeln, kind)`, `ghostVisit(match.ghost, state)`. Von Hand gewählte Legs: `GhostPicker`, `chosenGhost(legs)` |
| Zuletzt gespielt | `useLastSetup()`: vom Server, damit es auf allen Geräten dasselbe ist, dazu noch nicht hochgeladene Matches dieses Geräts. Nichts davon getrennt speichern |
| Aufstellung von zuletzt | `useRecentSetup()`, `null` nach Ablauf der Frist aus dem Profil |
| Einzelne Darts einer Aufnahme eingeben und ändern | `useVisitDarts()` mit `<DartSlots>` |
| Erklärung zu einem Bedienelement | `hint` am Baustein, sonst `<Hint about={…}>` |
| Nach Löschen, Zurücksetzen oder Ablehnen | `forgetPlayed(queries)`, sonst bleiben Ghost und letztes Match ohne Verbindung stehen |
| Zurücknehmen | `session.undo(undoSteps(match))`, damit die Aufnahme des Bots mitgeht |
| Aufnahme eintragen | `session.score(visit)`, `undo()`, `amend(eventId, visit)`, `endPlaces()`; werfen `EngineError` mit `code` |
| Eingabe übernehmen | `session.claim()`, wenn `view.canClaim` |
| Remote-Spiel | `view.turn` sagt, wer dran ist (`own`, `other`). Die Übernahme geschieht von selbst, dazu `session.takeBack(schritte)` und `session.enterForOthers()` |
| Zusage | `view.match.waiting`: noch nicht alle dabei, `turn` ist dann `null`. `session.answer('accepted' \| 'declined')`. Außerhalb des Matches `useInvitations()` und `useAnswerInvitation()` |
| Chat | `useChat(match, me)` im Match, `<ChatSection>` zum Nachlesen, beides in `src/chat` |
| Aufnahme bestätigen | `confirm` an der Eingabe: bekommt die Aufnahme und sagt mit `endingOf()`, was sie beendet. Ohne `confirm` zählt sie sofort |
| Konflikt lösen | `view.match.conflict`: `session.claim()` oder `session.discardLocal()` |
| Checkout-Weg | `suggestCheckouts(rest, darts, out, { preferredDoubles })` |
| Braucht der Checkout die Dartzahl? | `minDartsToFinish(rest, out, opened, in) < 3` |
| Nach Doppelversuchen fragen? | `attemptsPossible(before, after, bust, out, opened, in)` |
| Kennzahlen im Match | `summarize(state, participantIds)` |
| Ansagen | `useCaller(meta, state)` in der Ansicht, Schalter `<CallerToggle id />` |
| Statistik eines Matches | `<MatchStatsView meta state />`, Berechnung `matchStats()` |
| Heatmap mit Trefferverteilung | `<HeatmapSection players>`, ein oder zwei Spieler. Zählen in `src/screens/stats/heat.ts` |
| Werte über die Zeit | `trendPoints()`, `trainingPeriods()` in `src/screens/stats/periods.ts`, Diagramme in `src/ui/Charts.tsx` |
| Match laden, auch offline | `useMatchDetail(id, offline)` |
| Änderungen von anderen Geräten | `useLiveData()` in der `Shell` lädt neu, was sich geändert hat. Neue Abfragen brauchen einen Schlüssel aus `QUERIES` dort, sonst bleiben sie stehen |
| Spielanleitung | `<GuideDialog guide={guideOf(config)}>`, Beispiele in `src/ui/guides.ts`, Texte unter `guide` in `src/i18n` |
| lokale Matches in Listen | `loadAllLocal()`, `toListItem()` |
| neue Version | `useUpdateAvailable()`, `applyUpdate()` nach `session.settled()`, nur wenn das `true` ergibt |
| Seitentitel, Zurück, Aktion der Seite | `<PageHeader title sub back>`, Aktionen als Kinder |
| Feld mit Überschrift, ohne | `<Section title topic aside>`, `<Block>` |
| Zeile einer Einstellung | `<Setting label hint wide>`, für Schalter `<Toggle label hint>` |
| Sieg, Niederlage, läuft | `<OutcomeTag outcome>` |
| Zeitraum, einzelner Tag | `<PeriodPicker>` mit `instantsOf()` aus `src/ui/period.ts`, `<DateField>` |
| Match in einer Liste | `<MatchRow match onClick>` |
| Spielwerte nebeneinander | `<Comparison meta state full>` |
| Aufnahmen eines Legs | `<VisitSheet meta visits>`, Aufteilung `visitsByLeg()` |
| Modus, Regeln, Format wählen | `useGameSetup()` und `<GameFields>` |
| Texte und Ergebnisse je Modus | `src/ui/modes.ts`: Namen, Regeln, Fortschritt, Ergebnis einer Aufnahme und eines Matches |
| Eingabe je Modus | `scoringOf()` für alles, was jedes Feld zählt (X01, Checkout-Training, High Score), sonst `targetKeys()` und `<TargetInput>` |
| Code mit QR-Bild | `<CodeCard>`, eingeben mit `<CodeForm>`, beides in `src/screens/codes` |
| Spielstand ohne Konto verfolgen | `useBoard(code)`, mit `key={code}` |
| Runden und Begegnungen eines Turniers | `roundName()`, `sideName()`, `isReady()` in `src/screens/tournament/rounds.ts`, `<FixtureBox>` |
| Einmal sichtbarer Link | `<LinkDialog>` |
| Fehlertext | `t('errors.' + code)`, sonst `errors.unknown` |

Das Logo ist `public/brand/icon.svg`. Bei einer Änderung `favicon.svg` (größer im Rahmen, breitere Fugen), `favicon.ico` (16, 32 und 48 Pixel daraus), die PNG-Dateien und `BrandMark` in `src/ui/icons.tsx` mitziehen. Nichts unter `/icons/` ablegen: Apache leitet diesen Pfad in der Standardkonfiguration auf einen eigenen Ordner um. `maskable-512.png` und `apple-touch-icon.png` haben keine runden Ecken, weil das System sie zuschneidet.

`null` in Statistiken bedeutet „nicht erfasst“ oder „keine Daten“ und wird als „–“ gezeigt, nie als 0.

## Neuer Spielmodus

1. Regel in `docs/GAME-RULES.md`, Modul in `src/engine` und `backend/app/Game`, Eintrag in beiden Registern (`match.ts`, `MatchEngine::MODES`), bei vorgegebenem Ziel auch `target.ts` und `Target.php`.
2. Felder der Einstellungen in `MatchController` freigeben, Fälle in `scripts/conformance.gen.ts`, `npm run fixtures`, Regeln von Hand in `modes.test.ts` prüfen.
3. Texte in `src/ui/modes.ts` und `src/i18n`, Auswahl in `useGameSetup.ts` und `GameFields.tsx`.
