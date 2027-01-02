import { useTranslation } from 'react-i18next'
import { Dartboard } from './Dartboard'
import { dartShort } from './format'
import { GUIDE_FIGURES, type GuideId } from './guides'
import { Modal } from './Modal'
import './Guide.css'

/** How a game is played: what it is about, step by step, a visit or two, and what the settings mean. */
export function GuideDialog({
  guide,
  name,
  solo,
  places,
  open,
  onClose,
}: {
  guide: GuideId
  /** What the game is called. */
  name: string
  /** A training, which has neither legs to win against somebody nor places. */
  solo: boolean
  /** The others can play on after the win. */
  places: boolean
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Modal open={open} wide title={name} onClose={onClose}>
      {open ? <Guide guide={guide} solo={solo} places={places} label={`${t('guide.title')}: ${name}`} /> : null}
    </Modal>
  )
}

function Guide({ guide, solo, places, label }: { guide: GuideId; solo: boolean; places: boolean; label: string }) {
  const { t } = useTranslation()
  const { lit, examples } = GUIDE_FIGURES[guide]
  const list = (key: string) => t(`guide.${key}`, { returnObjects: true }) as string[]
  const terms = (key: string) => t(`guide.${key}`, { returnObjects: true }) as [string, string][]
  const texts = list(`${guide}.examples`)
  const options = [
    ...terms(`${guide}.options`).filter(([term]) => !solo || term !== 'Cut-Throat'),
    ...(solo ? [] : terms('format')),
    ...(places ? terms('places') : []),
  ]

  return (
    // Takes the focus, so that the arrow keys scroll: there is nothing else in it to go to.
    <article className="guide" aria-label={label} tabIndex={0}>
      <div className="guide-goal">
        <p>{t(`guide.${guide}.goal`)}</p>
        <div className="guide-board" aria-hidden="true">
          <Dartboard lit={lit} />
        </div>
      </div>

      <section>
        <h3>{t('guide.steps')}</h3>
        <ol className="guide-steps">
          {list(`${guide}.steps`).map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      <section>
        <h3>{t(examples.length > 1 ? 'guide.examples' : 'guide.example')}</h3>
        {examples.map((darts, i) => (
          <div key={i} className="guide-example">
            <p className="guide-darts fig" aria-hidden="true">
              {darts.map((code, n) => (
                <span key={n}>{dartShort(code)}</span>
              ))}
            </p>
            <p>{texts[i]}</p>
          </div>
        ))}
      </section>

      {options.length > 0 ? (
        <section>
          <h3>{t('guide.options')}</h3>
          <dl className="guide-terms">
            {options.map(([term, text]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </article>
  )
}
