import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import type { Locale } from '../api/types'
import { useSession } from '../app/session'
import { BrandMark } from '../ui/icons'
import { SegmentedControl } from '../ui/primitives'
import { Device, type DeviceKind } from './about/Device'
import { LastLeg } from './about/LastLeg'
import './AboutScreen.css'

/** Taken from the demo by e2e/about-shots.spec.ts: name.language.theme.webp */
const SHOTS = import.meta.glob<string>('./about/shots/*.webp', { query: '?url', import: 'default', eager: true })

type Size = readonly [width: number, height: number]
const TABLET: Size = [1194, 834]
const PHONE: Size = [393, 852]

/** One picture for each theme. The one that is not shown is not loaded either. phone: another one where there is no room for the large one. */
function Shot({ name, size, phone, alt, className = '' }: { name: string; size: Size; phone?: Size; alt: string; className?: string }) {
  const { i18n } = useTranslation()
  const url = (theme: string, kind = '') => SHOTS[`./about/shots/${name}${kind}.${i18n.language === 'de' ? 'de' : 'en'}.${theme}.webp`]
  return (
    <div className={`about-shot ${phone ? 'about-shot-both' : ''} ${className}`.trim()}>
      {(['dark', 'light'] as const).map((theme) => (
        <picture key={theme} className={`about-${theme}`}>
          {phone ? <source media="(max-width: 743px)" srcSet={url(theme, '-phone')} width={phone[0]} height={phone[1]} /> : null}
          <img src={url(theme)} width={size[0]} height={size[1]} alt={alt} loading="lazy" decoding="async" />
        </picture>
      ))}
    </div>
  )
}

const Text = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="about-text">
    <h2>{title}</h2>
    {children}
  </div>
)

/** A picture on the device it was taken on. */
function Mockup({ kind, className, ...shot }: { kind: DeviceKind; name: string; size: Size; alt: string; className?: string }) {
  return (
    <Device kind={kind} className={className}>
      <Shot {...shot} />
    </Device>
  )
}

/** What DartStats can do, for everybody who has the address. Shows nothing that belongs to somebody. */
export function AboutScreen() {
  const { t, i18n } = useTranslation()
  const { state } = useSession()
  const [params, setParams] = useSearchParams()
  const own = state.status === 'ready' ? state.me.settings.locale : null
  const wanted = params.get('lang')
  const language: Locale = wanted === 'de' || wanted === 'en' ? wanted : i18n.language === 'de' ? 'de' : 'en'

  // Also when the account arrives and brings its own language.
  useEffect(() => {
    if (i18n.language !== language) void i18n.changeLanguage(language)
  }, [i18n, i18n.language, language])
  // Only this page was read in another language.
  useEffect(() => () => {
    if (own) void i18n.changeLanguage(own)
  }, [i18n, own])

  const games = [t('modes.x01'), '301', '501', '701', t('modes.cricket'), t('modes.shanghai'), t('modes.clock'), t('modes.highscore'), t('modes.halveit'), t('modes.baseball'), t('modes.killer')].slice(1)
  const programs = [t('modes.bobs27'), t('modes.jdc'), t('modes.checkout'), t('modes.targets')]
  const facts = ['Home', 'Invite', 'Quiet', 'Offline', 'Backup', 'Update'] as const

  return (
    <div className="about">
      <header className="about-head">
        <span className="about-brand">
          <BrandMark size={36} />
          <span>{t('common.appName')}</span>
        </span>
        <SegmentedControl<Locale>
          ariaLabel={t('about.language')}
          value={language}
          onChange={(lang) => setParams({ lang }, { replace: true })}
          options={[
            { value: 'de', label: 'DE' },
            { value: 'en', label: 'EN' },
          ]}
        />
        <Link to="/" className="btn btn-secondary">
          {t(own ? 'about.open' : 'auth.signIn')}
        </Link>
      </header>

      <main>
        <section className="about-hero">
          <LastLeg>
            <h1>{t('about.title')}</h1>
            <p className="about-lead">{t('about.lead')}</p>
          </LastLeg>
        </section>

        <section className="about-part about-enter">
          <Text title={t('about.enterTitle')}>
            <p>{t('about.enter')}</p>
            <p>{t('about.enterFix')}</p>
          </Text>
          <Shot name="match" size={TABLET} phone={PHONE} alt={t('about.enterAlt')} />
        </section>

        <section className="about-part about-devices">
          <Text title={t('about.devicesTitle')}>
            <p>{t('about.devices')}</p>
          </Text>
          <div className="about-group">
            <Mockup kind="laptop" name="home" size={[1440, 820]} alt={t('about.devicesAltHome')} />
            <Mockup kind="tablet" name="result" size={[834, 1194]} alt={t('about.devicesAltResult')} className="about-upright" />
            <Mockup kind="phone" name="play-phone" size={PHONE} alt={t('about.devicesAltPlay')} className="about-small" />
          </div>
        </section>

        <section className="about-part about-remote">
          <Shot name="remote-ada" size={PHONE} alt={t('about.remoteAltOwn')} className="about-phone" />
          <Text title={t('about.remoteTitle')}>
            <p>{t('about.remote')}</p>
            <p>{t('about.remoteChat')}</p>
          </Text>
          <Shot name="remote-ben" size={PHONE} alt={t('about.remoteAltOther')} className="about-phone" />
        </section>

        <section className="about-part about-stats">
          <Text title={t('about.statsTitle')}>
            <p>{t('about.stats')}</p>
          </Text>
          <Shot name="stats" size={[1440, 900]} phone={PHONE} alt={t('about.statsAlt')} />
          <div className="about-hits">
            <p>{t('about.statsHonest')}</p>
            <Shot name="hits" size={[1430, 696]} phone={[738, 1608]} alt={t('about.hitsAlt')} />
          </div>
        </section>

        <div className="about-pair">
          <section className="about-part about-alone">
            <Text title={t('about.aloneTitle')}>
              <p>{t('about.alone')}</p>
              <p>{t('about.programs', { names: new Intl.ListFormat(language).format(programs) })}</p>
            </Text>
            <Shot name="bot" size={TABLET} phone={PHONE} alt={t('about.aloneAlt')} />
          </section>
          <section className="about-part about-cup">
            <Text title={t('about.cupTitle')}>
              <p>{t('about.cup')}</p>
            </Text>
            <Shot name="cup" size={TABLET} phone={PHONE} alt={t('about.cupAlt')} />
          </section>
        </div>

        <section className="about-tv">
          <div className="about-room">
            <Mockup kind="tv" name="tv" size={[1280, 720]} alt={t('about.tvAlt')} />
            <Mockup kind="phone" name="entry-phone" size={PHONE} alt={t('about.tvAltPhone')} className="about-small" />
          </div>
          <Text title={t('about.tvTitle')}>
            <p>{t('about.tv')}</p>
          </Text>
        </section>

        <section className="about-part about-games">
          <h2>{t('about.gamesTitle')}</h2>
          <ul>
            {games.map((game) => (
              <li key={game}>{game}</li>
            ))}
          </ul>
          <div className="about-board">
            <p>{t('about.games')}</p>
            <Mockup kind="tablet" name="cricket" size={TABLET} alt={t('about.gamesAlt')} />
          </div>
        </section>

        <section className="about-part about-own">
          <h2>{t('about.ownTitle')}</h2>
          <dl>
            {facts.map((fact) => (
              <div key={fact}>
                <dt>{t(`about.fact${fact}`)}</dt>
                <dd>{t(`about.fact${fact}Text`)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>

      <footer className="about-foot">
        <p>{t('about.invented')}</p>
        <Link to="/" className="btn btn-primary btn-lg">
          {t(own ? 'about.open' : 'auth.signIn')}
        </Link>
      </footer>
    </div>
  )
}
