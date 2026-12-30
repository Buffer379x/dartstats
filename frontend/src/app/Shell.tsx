import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, useLocation } from 'react-router'
import { useMe, useSession } from './session'
import { usePwaUpdate } from './pwaContext'
import {
  BrandMark,
  IconAdmin,
  IconHistory,
  IconHome,
  IconPlay,
  IconPlayers,
  IconProfile,
  IconSidebar,
  IconStats,
  IconTraining,
} from '../ui/icons'
import { useLayout } from '../ui/layout'
import { Badge, Button } from '../ui/primitives'
import './Shell.css'

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const layout = useLayout()
  const location = useLocation()
  const { updateReady, triggerUpdate } = usePwaUpdate()
  const [updating, setUpdating] = useState(false)
  const [tabletCollapseOverride, setTabletCollapseOverride] = useState<boolean | null>(null)

  const inMatch = location.pathname.startsWith('/match/')
  const offline = state.status === 'ready' && state.offline
  const collapsed =
    layout === 'tablet'
      ? (tabletCollapseOverride ?? (typeof window !== 'undefined' && window.innerWidth < 900))
      : false

  useEffect(() => {
    if (inMatch && layout === 'phone') {
      document.documentElement.classList.add('match-lock')
    } else {
      document.documentElement.classList.remove('match-lock')
    }
    return () => document.documentElement.classList.remove('match-lock')
  }, [inMatch, layout])

  const sidebarItems = [
    { to: '/', label: t('nav.dashboard'), icon: IconHome, end: true },
    { to: '/play', label: t('nav.play'), icon: IconPlay },
    { to: '/training', label: t('nav.training'), icon: IconTraining },
    { to: '/stats', label: t('nav.stats'), icon: IconStats },
    { to: '/history', label: t('nav.history'), icon: IconHistory },
    { to: '/players', label: t('nav.players'), icon: IconPlayers },
    { to: '/profile', label: t('nav.settings'), icon: IconProfile },
    ...(me.role === 'admin' ? [{ to: '/admin', label: t('nav.admin'), icon: IconAdmin }] : []),
  ]

  const tabItems = [
    { to: '/', label: t('nav.home'), icon: IconHome, end: true },
    { to: '/play', label: t('nav.play'), icon: IconPlay },
    { to: '/training', label: t('nav.training'), icon: IconTraining },
    { to: '/stats', label: t('nav.stats'), icon: IconStats },
    { to: '/profile', label: t('nav.profile'), icon: IconProfile },
  ]

  const initials = me.name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')

  return (
    <div className="shell">
      {layout !== 'phone' ? (
        <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label={t('common.appName')}>
          <div className="sidebar-brand">
            <NavLink to="/" className="brand-link" title={t('common.appName')}>
              <BrandMark size={28} />
              {!collapsed ? <span>{t('common.appName')}</span> : null}
            </NavLink>
            {layout === 'tablet' ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                aria-label={collapsed ? t('common.expandSidebar') : t('common.collapseSidebar')}
                onClick={() => setTabletCollapseOverride(!collapsed)}
              >
                <IconSidebar size={18} />
              </Button>
            ) : null}
          </div>

          <nav className="sidebar-nav">
            {sidebarItems.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}
                >
                  <Icon size={20} />
                  {!collapsed ? <span className="truncate">{item.label}</span> : null}
                </NavLink>
              )
            })}
          </nav>

          <div className="sidebar-footer">
            <NavLink to="/profile" className="sidebar-user" title={me.name}>
              <span className="user-avatar" aria-hidden="true">
                {initials || 'U'}
              </span>
              {!collapsed ? (
                <span className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
                  <span className="truncate" style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                    {me.name}
                  </span>
                  {offline ? <Badge tone="warning">{t('common.offline')}</Badge> : null}
                </span>
              ) : null}
            </NavLink>
          </div>
        </aside>
      ) : null}

      <div className={`shell-main ${inMatch ? 'match-mode' : ''}`}>
        {updateReady ? (
          <div className="update-banner" role="status">
            <span>{t('common.updateAvailable')}</span>
            <Button
              variant="primary"
              size="sm"
              disabled={updating}
              onClick={async () => {
                setUpdating(true)
                try {
                  await triggerUpdate()
                } finally {
                  setUpdating(false)
                }
              }}
            >
              {t('common.updateNow')}
            </Button>
          </div>
        ) : null}

        <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {children}
        </main>
      </div>

      {layout === 'phone' && !inMatch ? (
        <nav className="tabbar" aria-label={t('common.appName')}>
          {tabItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `tabbar-item ${isActive ? 'active' : ''}`}
              >
                <Icon size={21} />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>
      ) : null}
    </div>
  )
}
