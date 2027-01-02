/**
 * API contract, version 1. The backend returns exactly these shapes (camelCase,
 * ISO 8601 UTC timestamps). Endpoint list and semantics: docs/API.md.
 */
import type { DartsVisitInput, GameConfig, MatchEvent, TotalVisitInput } from '../engine/types'

export type Role = 'admin' | 'user'
export type Locale = 'de' | 'en'
export type ThemeChoice = 'system' | 'light' | 'dark'
/** auto: matches entered by others count at once. confirm: only after I accept them. */
export type ConsentMode = 'auto' | 'confirm'
/** remote: only where everybody enters on their own device. */
export type ConfirmVisits = 'off' | 'remote' | 'always'
export type Consent = 'pending' | 'accepted' | 'declined'
export type MatchContext = 'match' | 'training'
export type MatchStatus = 'live' | 'finished' | 'aborted'

export interface UserSettings {
  locale: Locale
  theme: ThemeChoice
  consentMode: ConsentMode
  /** members: every signed-in user may see my statistics. private: only me. */
  statsVisibility: 'members' | 'private'
  /** Best first, 1..20 and 25. */
  preferredDoubles: number[]
  inputMode: 'quick' | 'detailed'
  /** When a visit that is complete waits for a last look before it counts. Missing in the answer of an older server. */
  confirmVisits?: ConfirmVisits
  /** For how long after a match its setup is offered again, 1..1440. Missing in the answer of an older server. */
  lastSetupMinutes?: number
  /** One for each period and kind at most. */
  goals: Goal[]
  /** 20 at most, each name once. */
  programs: SavedProgram[]
}

/** A training somebody has put together and named. Only the owner sees it. */
export interface SavedProgram {
  /** 1..40 characters */
  name: string
  /** For one side. Random checkouts are drawn at the start, their targets are empty here. */
  config: GameConfig
}

/** What somebody wants to get done in every week (from Monday) or month. Only the owner sees it. */
export interface Goal {
  period: 'week' | 'month'
  /** matches: against others. sessions, minutes: training. count180: in both. */
  kind: 'matches' | 'sessions' | 'minutes' | 'count180'
  /** 1..9999 */
  target: number
}

export interface Me {
  id: number
  username: string
  role: Role
  playerId: string
  name: string
  settings: UserSettings
  /** There are invented matches or tournaments, see TestData. */
  demo?: boolean
}

/** Marks without a meaning of their own, compared with the ones before to notice changes made on other devices. */
export interface Pulse {
  /** Matches I may see, running ones included. */
  matches: string
  /** Finished matches of everybody, as the rankings show them. */
  results: string
  /** Profiles and open claims. */
  players: string
  tournaments: string
  /** My account with its settings, and my sets of darts. */
  account: string
}

export interface Session {
  user: Me | null
  /** Base64, 32 bytes. Encrypts offline data on this device. null when signed out. */
  offlineKey: string | null
  sessionLifetimeMinutes: number
  version: string
}

export interface Player {
  id: string
  name: string
  /** Account behind the player, null for guests. Used to pick scorekeepers. */
  userId: number | null
  /** 'bot' only on this device: the server does not list them. */
  type: 'user' | 'guest' | 'bot'
  isMe: boolean
  /** Guest created by me, or I am an administrator. */
  canManage: boolean
  archived: boolean
}

export interface MatchParticipant {
  id: string
  playerId: string
  name: string
  /** 'bot': the scoring device throws for it, the Dart Bot or the ghost. Which one follows from the player id. */
  type: 'user' | 'guest' | 'bot'
  consent: Consent
  /** Wants to confirm their visits in this match. Left out by this device, which does not know it of others. */
  confirm?: boolean
}

export interface MatchSide {
  name: string | null
  members: MatchParticipant[]
}

export interface MatchPermissions {
  score: boolean
  manage: boolean
}

export interface MatchMeta {
  id: string
  config: GameConfig
  context: MatchContext
  sides: MatchSide[]
  status: MatchStatus
  /** Number of stored events, equals the seq of the last one. */
  version: number
  /** Grows with every change, including claims and aborts. Used for polling. */
  revision: number
  leaseEpoch: number
  /** null unless it is one of the signed-in user's own devices. */
  controllerDeviceId: string | null
  controllerName: string | null
  /** null once the account has been deleted. */
  createdBy: number | null
  scorekeepers: number[]
  /** Everybody enters what they throw on their own device. */
  remote: boolean
  /** Not everybody has accepted yet. Until then nobody can enter anything, and the first no ends the match. */
  waiting?: boolean
  /** Somebody has gone home from the result. The others go with them. */
  closed?: boolean
  /** The next one between the same players, if `remote` and it has begun and was not given up. */
  rematch: string | null
  permissions: MatchPermissions
  /** The fixture of a tournament that is decided by it. */
  tournament: TournamentFixtureRef | null
  startedAt: string
  finishedAt: string | null
  winner: number | null
}

export type StoredEvent = MatchEvent & { seq: number; createdAt: string }

export interface MatchDetail extends MatchMeta {
  events: StoredEvent[]
  ghost: Ghost | null
}

/** months3: the latest legs that are at least three months old. */
export type GhostKind = 'random' | 'best' | 'recent' | 'months1' | 'months3' | 'months6' | 'months12' | 'chosen'

/** As it was entered. */
export type GhostVisit = Omit<DartsVisitInput, 'participant'> | Omit<TotalVisitInput, 'participant'>

/** A leg somebody has played to the end, without tie-break. */
export interface GhostLeg {
  date: string
  /** X01 and clock: darts. Otherwise points. */
  result: number
  darts: number
  visits: GhostVisit[]
}

/** What the ghost throws in a match: one leg after the other, then from the start again. */
export interface Ghost {
  kind: GhostKind
  legs: GhostLeg[]
}

/** The own ghosts under one set of rules. */
export interface GhostRules {
  config: Omit<GameConfig, 'format'>
  /** Indexes of legs, in the order they are thrown. */
  kinds: { kind: GhostKind; legs: number[] }[]
  legs: GhostLeg[]
  /** All of them there are, also those no ghost throws. */
  total: number
}

/** One of the own legs to choose, and the names of those it was played against. */
export type GhostLegChoice = GhostLeg & { against: string[] }

/** What the account has started last, to start it once more. */
export interface LastMatch {
  startedAt: string
  /** When it ended, or the last visit of one that is still running. Missing in the answer of an older server. */
  playedAt?: string
  config: GameConfig
  sides: { name: string | null; playerIds: string[] }[]
  remote: boolean
  ghost: Ghost | null
}

/** How much there is of what was invented. */
export interface TestData {
  matches: number
  tournaments: number
}

export interface MatchChanges {
  meta: MatchMeta
  /** Events with seq greater than the requested version. */
  events: StoredEvent[]
}

export interface MatchListItem {
  id: string
  /** See MatchMeta. The higher one of two copies is the newer one. */
  revision: number
  config: GameConfig
  context: MatchContext
  status: MatchStatus
  startedAt: string
  finishedAt: string | null
  winner: number | null
  sides: {
    name: string | null
    members: { playerId: string; name: string }[]
    setsWon: number
    legsWon: number
    points: number
    /** Only when places are played out. null = still playing, or not played out. */
    place?: number | null
  }[]
  myConsent: Consent | null
  /** See MatchMeta. */
  waiting?: boolean
  /** Who asks me to take part, as long as I have not answered and the match waits for it. */
  invitedBy?: string | null
}

/** Written by a player of a remote match. */
export interface ChatMessage {
  /** Given by the device, so that one sent twice is stored once. */
  id: string
  /** Grows from one to the next. */
  seq: number
  playerId: string
  name: string
  /** 1..500 characters */
  text: string
  sentAt: string
}

export interface Page<T> {
  data: T[]
  nextCursor: string | null
}

export interface CreateMatchRequest {
  id: string
  config: GameConfig
  context: MatchContext
  sides: { name: string | null; members: { id: string; playerId: string }[] }[]
  startedAt: string
  deviceId: string
  /** With the ghost among the players, and only then. */
  ghost?: Ghost
  /** Everybody enters their own visits. Needs two accounts, otherwise it is ignored. */
  remote?: boolean
  /** With `remote`: the match waits until everybody else with an account has accepted. */
  invite?: boolean
  /** With `remote`: the match it is the rematch of. There is one at a time, a second one is refused with `rematch_begun`. */
  rematchOf?: string
  /** Counts there if the fixture is open and the players are those of it. Otherwise it is an ordinary match. */
  tournament?: TournamentFixtureRef
}

export interface AppendEventsRequest {
  deviceId: string
  leaseEpoch: number
  baseVersion: number
  events: (MatchEvent & { createdAt: string })[]
}

/** What a device has seen of a match. The server lets it take over only if that is still so. */
export interface ClaimExpectation {
  version?: number
  leaseEpoch?: number
}

/** null always means: not recorded or no data. Never shown as 0. */
export interface ProgramStats {
  /** Without format, numbers drawn (Killer) and targets drawn (random checkouts). */
  config: Omit<GameConfig, 'format'>
  sessions: number
  /** null where there is none: Killer, teams, a clock never finished. */
  best: number | null
  bestAt: string | null
  average: number | null
  /** Darts that had an effect. null where nothing is aimed at. */
  hits: number | null
  darts: number
  minutes: number
  /** The latest 30 results, the oldest first. */
  history: { date: string; result: number }[]
}

export interface PlayerStats {
  playerId: string
  /** Against others, without training. */
  matches: {
    played: number
    won: number
    lost: number
    winRate: number | null
    currentStreak: number
    bestStreak: number
    legsWon: number
    legsLost: number
    setsWon: number
    setsLost: number
  }
  /** Training included. */
  legs: { won: number; lost: number; bestDarts: number | null; worstDarts: number | null; averageDarts: number | null }
  sets: { won: number; lost: number }
  x01: {
    visits: number
    darts: number
    average: number | null
    first9: number | null
    bestMatchAverage: number | null
    highestVisit: number | null
    highestOpening: number | null
    /** Standard deviation of the visit scores, busts included as 0. */
    deviation: number | null
    ranges: { from: number; to: number; count: number }[]
    count180: number
  }
  checkout: {
    count: number
    highest: number | null
    average: number | null
    over100: number
    /** Only from visits whose attempts were recorded. */
    rate: number | null
    recordedHits: number
    recordedAttempts: number
    /** Visits where attempts mattered / were recorded. */
    relevantVisits: number
    recordedVisits: number
    /** Double out and detailed scoring only. `darts`: where the darts aimed at this double landed. */
    doubles: { segment: number; hits: number; attempts: number; darts: Record<string, number> }[]
  }
  cricket: { visits: number; darts: number; marksPerRound: number | null }
  /** Every mode except X01 and Cricket, one entry for each set of rules. */
  programs: ProgramStats[]
  /** X01 by day, in the time zone asked for. Every rate comes with what it is based on, so that days can be added up. */
  trend: {
    date: string
    average: number | null
    darts: number
    matches: number
    first9: number | null
    first9Darts: number
    /** Only from visits whose attempts were recorded. null: none were. */
    checkoutHits: number | null
    checkoutAttempts: number | null
  }[]
  /** When the best values were reached first. */
  records: Record<'average' | 'visit' | 'checkout' | 'leg', StatRecord | null>
  opponents: {
    playerId: string
    name: string
    played: number
    won: number
    /** Won by this opponent. With more sides somebody else may have won. null = private. */
    lost: number | null
    legsWon: number
    /** Legs of this opponent in the same matches. null = private. */
    legsLost: number | null
  }[]
  modes: { mode: string; played: number; won: number }[]
  /** Detailed scoring only. key: dart code (T20, DB, M, ...). */
  darts: Record<string, number>
  /** Darts that missed a given target. Where they landed is not known, so they are not part of `darts`. */
  offTarget: number
  training: { sessions: number; minutes: number; days: { date: string; sessions: number; minutes: number }[] }
}

export interface StatRecord {
  /** null in the statistics of somebody else. */
  matchId: string | null
  date: string
}

/** Follows from the matches, so a correction can take it back. */
export interface Achievement {
  /** In `leg` fewer is better. */
  kind: 'wins' | 'streak' | 'titles' | 'count180' | 'checkout' | 'leg' | 'average' | 'nineMarks' | 'matches' | 'sessions' | 'bobs27'
  /** Best value or how many so far. null: none yet. */
  value: number | null
  /** From easy to hard. `reached`: where it was reached first. `matchId` is null for titles and for somebody else. */
  tiers: { goal: number; reached: StatRecord | null }[]
}

/** What somebody throws with. Only the owner sees it. */
export interface Equipment extends EquipmentInput {
  id: string
  /** In use right now. */
  active: boolean
  /** When it was in use, oldest first. Matches that began in between were played with it. to = null: still is. */
  uses: { from: string; to: string | null }[]
  /** X01 only, except for the number of matches. */
  figures: {
    matches: number
    darts: number
    average: number | null
    first9: number | null
    count180: number
    /** Only from visits whose attempts were recorded. */
    checkoutHits: number
    checkoutAttempts: number
  }
}

export interface EquipmentInput {
  name: string
  barrel: string | null
  shaft: string | null
  flight: string | null
  /** Grams, one decimal place. */
  weight: number | null
}

export interface PlayerClaim {
  id: number
  guest: { id: string; name: string }
  user: { id: number; name: string }
  canDecide: boolean
  createdAt: string
}

export interface AdminUser {
  id: number
  username: string
  name: string
  role: Role
  active: boolean
  lastLoginAt: string | null
  createdAt: string
}

export interface Invitation {
  id: number
  role: Role
  guest: { id: string; name: string } | null
  createdAt: string
  expiresAt: string
  usedAt: string | null
}

/** The link is only returned once, on creation. */
export interface CreatedLink {
  url: string
  expiresAt: string
}

export interface AdminSettings {
  invitationsEnabled: boolean
  /** May every member invite friends or only administrators? */
  membersMayInvite: boolean
  backupKeepDays: number
  automaticBackups: boolean
}

export interface BackupInfo {
  name: string
  size: number
  createdAt: string
  version: string
  reason: 'manual' | 'scheduled' | 'pre-update' | 'pre-restore' | 'pre-reset'
}

/** How the last restoring from within the app has ended. returned: it failed, and the data from before is back. failed: nothing was changed. */
export interface RestoreResult {
  name: string
  result: 'restored' | 'returned' | 'failed'
  at: string
}

export interface DeploymentRecord {
  version: string
  previous: string | null
  action: 'deploy' | 'rollback'
  status: 'success' | 'failed'
  message: string | null
  at: string
}

export interface UpdateStatus {
  installed: { version: string; commit: string | null; builtAt: string | null }
  latest: { version: string; publishedAt: string; notes: string; url: string } | null
  state: 'current' | 'outdated' | 'unknown'
  /** This installation can replace itself, see POST /admin/updates/install. */
  canInstall: boolean
  /** The version before, if it is still on the webspace and runs with this database, see POST /admin/updates/rollback. */
  previous: string | null
  /** Why latest is unknown. */
  reason: 'not_configured' | 'unreachable' | null
  checkedAt: string | null
  workflowUrl: string | null
  workflowRun: { status: string; conclusion: string | null; url: string; at: string } | null
  deployments: DeploymentRecord[]
}

/** One player in the rankings. The figures are those of PlayerStats. */
export interface RankingEntry {
  playerId: string
  name: string
  x01: Pick<PlayerStats['x01'], 'darts' | 'average' | 'first9' | 'count180'> & { first9Darts: number }
  checkout: Pick<PlayerStats['checkout'], 'highest' | 'rate' | 'recordedHits' | 'recordedAttempts' | 'relevantVisits' | 'recordedVisits'>
  cricket: Pick<PlayerStats['cricket'], 'darts' | 'marksPerRound'>
  matches: Pick<PlayerStats['matches'], 'played' | 'won' | 'winRate'>
}

export interface TournamentFixtureRef {
  id: string
  fixture: string
}

export type TournamentKind = 'knockout' | 'league'

export interface TournamentEntrant {
  name: string | null
  members: { playerId: string; name: string }[]
}

export interface CreateTournamentRequest {
  id: string
  name: string
  kind: TournamentKind
  /** X01 or Cricket: two sides and always a winner. */
  config: GameConfig
  /** In the order of the seeds. All of the same size. */
  entrants: { name: string | null; playerIds: string[] }[]
  /** League: how often everybody meets everybody. */
  times?: 1 | 2
  /** Knockout: the losers of the semifinals play for the third place. */
  third?: boolean
  /** League: the newest season so far, which ends with this one. */
  previous?: string
}

export interface SetWalkoverRequest {
  /** Side that goes on without a match. null takes the decision back. */
  winner: 0 | 1 | null
  /** Who was on the screen. Refused if somebody else has come that far in the meantime. */
  entrants: [number | null, number | null]
}

export interface TournamentSummary {
  id: string
  name: string
  kind: TournamentKind
  config: GameConfig
  createdAt: string
  /** Counts up in a league, null in a knockout. */
  season: number | null
  /** Everything is played, or the next season has begun. */
  finished: boolean
  /** Index of the entrant. null while it goes on, or when two share the top of the table. */
  winner: number | null
  entrants: TournamentEntrant[]
}

export interface Standing {
  entrant: number
  place: number
  played: number
  won: number
  lost: number
  legsWon: number
  legsLost: number
}

/** The winner or the loser of another fixture. */
export type FixtureSource = { winnerOf: string } | { loserOf: string }

/** Sides are in the order of `entrants`, whoever began. */
export interface Fixture {
  id: string
  /** null: not known yet, see `from`. */
  entrants: [number | null, number | null]
  from: [FixtureSource | null, FixtureSource | null]
  /** id is null for who may not see the match itself. */
  match: { id: string | null; status: 'live' | 'finished' } | null
  /** Sets, or legs where one set is played. */
  score: [number, number] | null
  winner: 0 | 1 | null
  walkover: boolean
}

/** All seasons, the newest first, and the table over all of them. */
export interface League {
  seasons: TournamentSummary[]
  total: (TournamentEntrant & Omit<Standing, 'entrant'> & { seasons: number; titles: number })[]
}

export interface Tournament extends TournamentSummary {
  canManage: boolean
  /** The newest season of a league. Only this one can be followed by another. */
  latest: boolean
  rounds: Fixture[][]
  /** League only. Equal in wins, leg difference and legs won means the same place. */
  standings: Standing[] | null
}

/** The own scoreboard for a television. */
export interface SharedBoard {
  code: string
  url: string
  expiresAt: string
  /** What it shows now. null: waiting for the next one. */
  matchId: string | null
}

/** A match as anybody with the code of a board sees it. */
export interface BoardMatch extends Pick<MatchMeta, 'id' | 'revision' | 'version' | 'config' | 'status'> {
  sides: { name: string | null; members: { id: string; name: string }[] }[]
}

/** All it takes to show a score. */
export type ScoreMeta = Pick<BoardMatch, 'config' | 'sides'>

export interface BoardView {
  /** null: waiting for the next one. */
  match: BoardMatch | null
  /** For the same match only those after the version asked for, otherwise all. */
  events: StoredEvent[]
}

export interface ApiErrorBody {
  /** Stable machine-readable code. The client translates it. */
  code: string
  message: string
  /** Validation errors: field -> codes. */
  errors?: Record<string, string[]>
  /** rematch_begun: the one that has begun, if the user may see it. */
  rematch?: string
  /** version_conflict and lease_lost carry the current match. */
  match?: MatchDetail
}
