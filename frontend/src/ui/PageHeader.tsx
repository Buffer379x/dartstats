import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { IconChevronLeft } from './icons'

/** The head of every page. One that was reached from another one leads back there. */
export function PageHeader({
  title,
  sub,
  back,
  children,
}: {
  title: string
  /** What it is about, in one line. */
  sub?: ReactNode
  back?: string
  /** What can be done here, at the right. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="page-header">
      <div className="page-heading">
        {back ? (
          <Link to={back} className="btn btn-ghost btn-icon back" aria-label={t('common.back')}>
            <IconChevronLeft size={26} />
          </Link>
        ) : null}
        <div>
          <h1 className="page-title">{title}</h1>
          {sub ? <div className="page-sub">{sub}</div> : null}
        </div>
      </div>
      {children}
    </div>
  )
}
