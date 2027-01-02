import { lazy, Suspense, useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import i18n from '../i18n'
import { AchievementsScreen } from '../screens/AchievementsScreen'
import { AdminScreen } from '../screens/AdminScreen'
import { AuthScreen } from '../screens/AuthScreen'
import { HistoryScreen } from '../screens/HistoryScreen'
import { HomeScreen } from '../screens/HomeScreen'
import { JoinScreen } from '../screens/JoinScreen'
import { MatchScreen } from '../screens/MatchScreen'
import { NewMatchScreen } from '../screens/NewMatchScreen'
import { PlayersScreen } from '../screens/PlayersScreen'
import { ProfileScreen } from '../screens/ProfileScreen'
import { StatsScreen } from '../screens/StatsScreen'
import { TournamentScreen } from '../screens/TournamentScreen'
import { TournamentSetupScreen } from '../screens/TournamentSetupScreen'
import { TournamentsScreen } from '../screens/TournamentsScreen'
import { EquipmentScreen } from '../screens/EquipmentScreen'
import { TrainingScreen } from '../screens/TrainingScreen'
import { TvScreen } from '../screens/TvScreen'
import { PasswordConfirmProvider } from '../ui/PasswordConfirm'
import { LoadingState } from '../ui/primitives'
import { readStoredTheme, watchSystemTheme } from '../ui/theme'
import { ToastProvider } from '../ui/Toast'
import { PwaProvider } from './pwaContext'
import { SessionProvider, useSession } from './session'
import { Shell } from './Shell'

/** Hardly anybody who uses the app comes by here. */
const AboutScreen = lazy(() => import('../screens/AboutScreen').then((m) => ({ default: m.AboutScreen })))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
})

function AppRoutes() {
  const { state } = useSession()
  const [authBanner, setAuthBanner] = useState<string | null>(null)

  const themeChoice = state.status === 'ready' ? state.me.settings.theme : readStoredTheme()
  const userLocale = state.status === 'ready' ? state.me.settings.locale : null

  useEffect(() => watchSystemTheme(themeChoice), [themeChoice])

  useEffect(() => {
    if (userLocale && i18n.language !== userLocale) {
      void i18n.changeLanguage(userLocale)
    }
  }, [userLocale])

  return (
    <Routes>
      <Route
        path="/join"
        element={<JoinScreen onPasswordResetDone={(msg) => setAuthBanner(msg)} />}
      />
      <Route path="/tv" element={<TvScreen />} />
      <Route path="/about" element={<Suspense><AboutScreen /></Suspense>} />
      <Route
        path="*"
        element={
          state.status === 'loading' ? (
            <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <LoadingState />
            </div>
          ) : state.status === 'anonymous' ? (
            <AuthScreen bannerMessage={authBanner} />
          ) : (
            // Nothing of a screen may stay for another account.
            <Shell key={state.me.id}>
              <Routes>
                <Route path="/" element={<HomeScreen />} />
                <Route path="/play" element={<NewMatchScreen />} />
                <Route path="/match/:id" element={<MatchScreen />} />
                <Route path="/training" element={<TrainingScreen />} />
                <Route path="/tournaments" element={<TournamentsScreen />} />
                <Route path="/tournaments/new" element={<TournamentSetupScreen />} />
                <Route path="/tournaments/:id" element={<TournamentScreen />} />
                <Route path="/stats" element={<StatsScreen />} />
                <Route path="/history" element={<HistoryScreen />} />
                <Route path="/players" element={<PlayersScreen />} />
                <Route path="/equipment" element={<EquipmentScreen />} />
                <Route path="/achievements" element={<AchievementsScreen />} />
                <Route path="/profile" element={<ProfileScreen />} />
                <Route path="/admin" element={<AdminScreen />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Shell>
          )
        }
      />
    </Routes>
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <PwaProvider>
          <SessionProvider>
            <PasswordConfirmProvider>
              <BrowserRouter>
                <AppRoutes />
              </BrowserRouter>
            </PasswordConfirmProvider>
          </SessionProvider>
        </PwaProvider>
      </ToastProvider>
    </QueryClientProvider>
  )
}
