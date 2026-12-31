import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { IconChevronLeft } from './icons'

/** A page reached from another one is titled smaller and leads back there, like in a native app. */
export function PageHeader({ title, back, children }: { title: string; back?: string; children?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className={`page-header ${back ? 'page-header-sub' : ''}`}>
      <div className="row">
        {back ? (
          <Link to={back} className="btn btn-ghost btn-icon back" aria-label={t('common.back')}>
            <IconChevronLeft size={26} />
          </Link>
        ) : null}
        <h1 className="page-title">{title}</h1>
      </div>
      {children}
    </div>
  )
}
