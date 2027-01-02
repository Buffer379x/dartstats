import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation } from 'react-router'
import { InvitationCard } from './InvitationCard'
import { useMe, useSession } from './session'
import { usePwaUpdate } from './pwaContext'
import { useLiveData } from './useLiveData'
import {
  BrandMark,
  IconAdmin,
  IconHistory,
  IconHome,
  IconPlayers,
  IconProfile,
  IconStats,
  IconTraining,
  IconTrophy,
} from '../ui/icons'
import { useLayout } from '../ui/layout'
import { Button, Tag } from '../ui/primitives'
import './Shell.css'

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const layout = useLayout()
  const { pathname } = useLocation()
  const { updateReady, triggerUpdate } = usePwaUpdate()
  const [updating, setUpdating] = useState(false)

  // While a match is running, the whole screen belongs to it. Setting one up is a step on the way there.
  const inMatch = pathname.startsWith('/match/')
  const hasTabbar = layout === 'phone' && !inMatch && pathname !== '/play' && pathname !== '/tournaments/new'
  const offline = state.status === 'ready' && state.offline

  // In a match the screen asks for itself.
  useLiveData(!offline && !inMatch, pathname)

  useEffect(() => {
    document.documentElement.classList.toggle('match-lock', inMatch)
    return () => document.documentElement.classList.remove('match-lock')
  }, [inMatch])

  // The address changes without a new page, so a screen reader would not notice.
  const [arrived, setArrived] = useState('')
  const before = useRef(pathname)
  const content = useRef<HTMLElement>(null)
  useEffect(() => {
    if (before.current === pathname) return
    before.current = pathname
    // The heading comes with the data on some screens, in a match for example.
    let tries = 0
    const timer = setInterval(() => {
      const heading = document.querySelector('main h1')?.textContent
      if (heading) setArrived(heading)
      if (heading || ++tries === 25) clearInterval(timer)
    }, 400)
    return () => clearInterval(timer)
  }, [pathname])

  const main = [
    { to: '/', label: t('nav.home'), icon: IconHome },
    { to: '/training', label: t('nav.training'), icon: IconTraining },
    { to: '/history', label: t('nav.history'), icon: IconHistory },
    { to: '/stats', label: t('nav.stats'), icon: IconStats },
  ]
  const tournaments = { to: '/tournaments', label: t('nav.tournaments'), icon: IconTrophy }
  const more = [
    { to: '/players', label: t('nav.players'), icon: IconPlayers },
    ...(me.role === 'admin' ? [{ to: '/admin', label: t('nav.admin'), icon: IconAdmin }] : []),
    { to: '/profile', label: me.name, icon: IconProfile },
  ]
  const profileTab = { to: '/profile', label: t('nav.profile'), icon: IconProfile }

  const link = ({ to, label, icon: Icon }: (typeof main)[number], also?: string[]) => (
    <NavLink
      key={to}
      to={to}
      end={to === '/'}
      className={({ isActive }) => `nav-item ${isActive || also?.some((path) => pathname === path || pathname.startsWith(`${path}/`)) ? 'active' : ''}`}
    >
      <Icon size={24} />
      <span className="truncate">{label}</span>
    </NavLink>
  )

  /** While there are invented matches, nobody is to take the figures for real ones. */
  const demo = (className: string) =>
    !me.demo ? null : me.role === 'admin' ? (
      <Link to="/admin?area=test-data" className={className}>
        {t('nav.demo')}
      </Link>
    ) : (
      <span className={className}>{t('nav.demo')}</span>
    )

  return (
    <div className={`shell shell-${layout} ${hasTabbar ? 'has-tabbar' : ''}`}>
      <p className="sr-only" aria-live="polite">
        {arrived}
      </p>
      {layout !== 'phone' && !inMatch ? (
        <>
        <a
          className="skip-link"
          href="#content"
          onClick={(e) => {
            e.preventDefault()
            content.current?.focus()
          }}
        >
          {t('nav.skip')}
        </a>
        <nav className="sidebar" aria-label={t('nav.label')}>
          <NavLink to="/" className="brand" aria-label={t('common.appName')}>
            <BrandMark size={32} />
            {layout === 'desktop' ? <span>{t('common.appName')}</span> : null}
          </NavLink>
          {main.map((item) => link(item, item.to === '/' ? ['/play'] : undefined))}
          {link(tournaments)}
          <div className="sidebar-gap" />
          {offline ? <Tag tone="warning">{t('common.offline')}</Tag> : null}
          {demo('demo-mark')}
          {more.map((item) => link(item))}
        </nav>
        </>
      ) : null}

      <main id="content" ref={content} tabIndex={-1} className={`shell-main ${inMatch ? 'shell-match' : ''}`}>
        {updateReady && !inMatch ? (
          <div className="update-bar" role="status">
            <span>{t('common.updateAvailable')}</span>
            <Button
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
        {layout === 'phone' && !inMatch ? demo('demo-bar') : null}
        {children}
      </main>

      {inMatch ? null : <InvitationCard enabled={!offline} />}

      {hasTabbar ? (
        <nav className="tabbar" aria-label={t('nav.label')}>
          {main.map((item) => link(item, item.to === '/' ? ['/tournaments'] : undefined))}
          {link(profileTab, ['/players', '/admin'])}
        </nav>
      ) : null}
    </div>
  )
}
