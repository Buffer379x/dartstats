import { API_BASE, LONG, del, get, patch, post, put, query } from './client'
import type {
  Achievement, AdminSettings, AdminUser, AppendEventsRequest, BackupInfo, BoardView, ClaimExpectation, Consent, CreatedLink, Equipment, EquipmentInput, CreateMatchRequest, CreateTournamentRequest, GhostLegChoice, GhostRules, Invitation, LastMatch, League,
  ChatMessage, Locale, MatchChanges, MatchDetail, MatchListItem, MatchMeta, Me, Page, Player, PlayerClaim, PlayerStats, Pulse, RankingEntry, RestoreResult, Role,
  Session, SetWalkoverRequest, SharedBoard, Tournament, TournamentSummary, UpdateStatus, UserSettings,
  TestData,
} from './types'

export interface StatsFilter {
  from?: string
  to?: string
  mode?: string
  context?: string
  opponent?: string
  /** Own statistics only. */
  equipment?: string
}

export interface MatchFilter extends StatsFilter {
  status?: string
  cursor?: string | null
  /** With an opponent: only what counts in the statistics of both. */
  counted?: '1'
  /** Only those that wait for this account to say whether it takes part. */
  invited?: '1'
}

export const api = {
  session: () => get<Session>('/session'),
  login: (body: { username: string; password: string; remember: boolean }) => post<Session>('/login', body),
  logout: () => post<void>('/logout'),
  inspectLink: (token: string) =>
    post<{ kind: 'register' | 'password_reset'; guestName: string | null; expiresAt: string }>('/links/inspect', { token }),
  register: (body: { token: string; username: string; name: string; password: string; locale: Locale }) =>
    post<Session>('/register', body),
  resetPassword: (body: { token: string; password: string }) => post<void>('/password-reset', body),
  updateMe: (body: { name?: string; settings?: Partial<UserSettings> }) => patch<Me>('/me', body),
  /** One mark for each part of the app. Another one than before means that something has changed there. */
  pulse: (signal?: AbortSignal) => get<Pulse>('/pulse', signal),
  changeUsername: (body: { username: string; password: string }) => put<Me>('/me/username', body),
  changePassword: (body: { currentPassword: string; password: string }) => put<void>('/me/password', body),
  confirmPassword: (password: string) => post<void>('/me/confirm-password', { password }),
  exportUrl: (format: 'json' | 'csv') => `${API_BASE}/me/export?format=${format}`,

  ghosts: () => get<GhostRules[]>('/me/ghosts'),
  /** All own legs under these rules, a page at a time. */
  ghostLegs: (rules: GhostRules['config'], sort: 'recent' | 'best', offset: number, signal?: AbortSignal) =>
    get<{ legs: GhostLegChoice[]; total: number }>(`/me/ghosts/legs${query({ rules: JSON.stringify(rules), sort, offset })}`, signal),
  lastMatch: (signal?: AbortSignal) => get<LastMatch | undefined>('/me/last-match', signal),

  players: () => get<Player[]>('/players'),
  createGuest: (body: { id: string; name: string }) => post<Player>('/players', body),
  updateGuest: (id: string, body: { name?: string; archived?: boolean }) => patch<Player>(`/players/${id}`, body),
  /** A guest disappears into another profile. */
  mergeGuest: (id: string, into: string) => post<void>(`/players/${id}/merge`, { into }),
  /** For the own profile the password goes with it. For others it has to be confirmed before. */
  resetPlayer: (id: string, password?: string) => post<void>(`/players/${id}/reset`, password === undefined ? undefined : { password }),
  stats: (id: string, filter: StatsFilter, signal?: AbortSignal) =>
    get<PlayerStats>(`/players/${id}/stats${query({ ...filter, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })}`, signal),
  achievements: (playerId: string, signal?: AbortSignal) => get<Achievement[]>(`/players/${playerId}/achievements`, signal),
  equipment: (signal?: AbortSignal) => get<Equipment[]>('/equipment', signal),
  saveEquipment: (id: string, body: EquipmentInput) => put<Equipment[]>(`/equipment/${id}`, body),
  useEquipment: (id: string, from: string, active = true) => put<Equipment[]>('/equipment/active', { id, from, active }),
  deleteEquipment: (id: string) => del<Equipment[]>(`/equipment/${id}`),
  rankings: (filter: Pick<StatsFilter, 'from' | 'to' | 'context'>, signal?: AbortSignal) =>
    get<RankingEntry[]>(`/rankings${query({ ...filter })}`, signal),
  health: () => get<{ status: string; version: string }>('/health'),

  claims: () => get<PlayerClaim[]>('/claims'),
  claimGuest: (guestId: string) => post<PlayerClaim>(`/players/${guestId}/claims`),
  approveClaim: (id: number) => post<void>(`/claims/${id}/approve`),
  rejectClaim: (id: number) => post<void>(`/claims/${id}/reject`),

  matches: (filter: MatchFilter, signal?: AbortSignal) =>
    get<Page<MatchListItem>>(`/matches${query({ ...filter })}`, signal),
  /** The revision of those that still exist. */
  matchRevisions: (ids: string[]) => post<Record<string, number>>('/matches/revisions', { ids }),
  match: (id: string) => get<MatchDetail>(`/matches/${id}`),
  /** undefined = nothing changed. */
  matchChanges: (id: string, revision: number, version: number, signal?: AbortSignal) =>
    get<MatchChanges | undefined>(`/matches/${id}/changes${query({ revision, version })}`, signal),
  createMatch: (body: CreateMatchRequest) => post<MatchDetail>('/matches', body),
  appendEvents: (id: string, body: AppendEventsRequest) => post<MatchMeta>(`/matches/${id}/events`, body),
  claimMatch: (id: string, deviceId: string, expected: ClaimExpectation = {}) =>
    post<MatchDetail>(`/matches/${id}/claim`, { deviceId, ...expected }),
  abortMatch: (id: string, body: { deviceId: string; leaseEpoch: number }) => post<MatchMeta>(`/matches/${id}/abort`, body),
  /** From the result to the home screen, and the others with me. */
  closeMatch: (id: string, version: number) => post<void>(`/matches/${id}/close`, { version }),
  deleteMatch: (id: string) => del(`/matches/${id}`),
  setScorekeepers: (id: string, userIds: number[]) => put<MatchMeta>(`/matches/${id}/scorekeepers`, { userIds }),
  setParticipation: (id: string, consent: Exclude<Consent, 'pending'>) =>
    put<void>(`/matches/${id}/participation`, { consent }),
  /** Those after this number, the oldest first, 200 at most. */
  messages: (id: string, after: number, signal?: AbortSignal) => get<ChatMessage[]>(`/matches/${id}/messages${query({ after })}`, signal),
  sendMessage: (id: string, body: { id: string; text: string }) => post<ChatMessage>(`/matches/${id}/messages`, body),

  tournaments: (signal?: AbortSignal) => get<TournamentSummary[]>('/tournaments', signal),
  tournament: (id: string, signal?: AbortSignal) => get<Tournament>(`/tournaments/${id}`, signal),
  seasons: (id: string, signal?: AbortSignal) => get<League>(`/tournaments/${id}/seasons`, signal),
  createTournament: (body: CreateTournamentRequest) => post<Tournament>('/tournaments', body),
  deleteTournament: (id: string) => del(`/tournaments/${id}`),
  setWalkover: (id: string, fixture: string, body: SetWalkoverRequest) =>
    put<Tournament>(`/tournaments/${id}/walkovers/${fixture}`, body),

  /** undefined = none is open. */
  sharedBoard: () => get<SharedBoard | undefined>('/me/board'),
  shareBoard: (matchId: string) => post<SharedBoard>('/me/board', { matchId }),
  closeBoard: () => del('/me/board'),
  /** Works without signing in. undefined = nothing changed. */
  viewBoard: (code: string, known?: { match: string; revision: number; version: number }) =>
    post<BoardView | undefined>('/boards/view', { code, ...known }),

  invitations: () => get<Invitation[]>('/invitations'),
  createInvitation: (body: { role?: Role; guestPlayerId?: string | null; expiresInDays?: number }) =>
    post<CreatedLink>('/invitations', body),
  deleteInvitation: (id: number) => del(`/invitations/${id}`),

  admin: {
    users: () => get<AdminUser[]>('/admin/users'),
    updateUser: (id: number, body: { role?: Role; active?: boolean }) => patch<AdminUser>(`/admin/users/${id}`, body),
    resetLink: (id: number) => post<CreatedLink>(`/admin/users/${id}/reset-link`),
    deleteUser: (id: number) => del(`/admin/users/${id}`),
    settings: () => get<AdminSettings>('/admin/settings'),
    saveSettings: (body: Partial<AdminSettings>) => put<AdminSettings>('/admin/settings', body),
    updates: () => get<UpdateStatus>('/admin/updates'),
    checkUpdates: () => post<UpdateStatus>('/admin/updates/check'),
    /** The answer only means that the package is fine. See app/update.ts for the rest. */
    installUpdate: (version: string) => post<{ version: string }>('/admin/updates/install', { version }),
    /** Likewise for the version before, which is still on the webspace. */
    rollback: (version: string) => post<{ version: string }>('/admin/updates/rollback', { version }),
    /** accounts: all but the own one. Only together with the guests. */
    resetAll: (body: { guests: boolean; accounts?: boolean }) => post<void>('/admin/reset', body, LONG),
    testData: () => get<TestData>('/admin/test-data'),
    /** Takes a few seconds for each part. */
    inventTestData: (body: { part: 'matches' } | { part: 'knockout' | 'league'; name: string }) => post<TestData>('/admin/test-data', body),
    clearTestData: () => del('/admin/test-data'),
    backups: () => get<BackupInfo[]>('/admin/backups'),
    createBackup: () => post<BackupInfo>('/admin/backups'),
    backupUrl: (name: string) => `${API_BASE}/admin/backups/${encodeURIComponent(name)}/download`,
    deleteBackup: (name: string) => del(`/admin/backups/${encodeURIComponent(name)}`),
    /** Puts a code into a file on the webspace and says where. */
    restoreCode: () => post<{ file: string }>('/admin/restore-code'),
    /** The answer only means that it has begun. See app/restore.ts for the rest. */
    restoreBackup: (name: string, code: string) => post<void>(`/admin/backups/${encodeURIComponent(name)}/restore`, { code }),
    lastRestore: () => get<RestoreResult | undefined>('/admin/restore'),
  },
}
