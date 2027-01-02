import type { ReactNode } from 'react'
import './Device.css'

export type DeviceKind = 'phone' | 'tablet' | 'laptop' | 'tv'

/** A device drawn around a picture of the app. */
export function Device({ kind, className = '', children }: { kind: DeviceKind; className?: string; children: ReactNode }) {
  return (
    <div className={`device device-${kind} ${className}`.trim()}>
      <div className="device-body">
        {kind === 'laptop' ? (
          <div className="device-bar" aria-hidden="true">
            <i />
            <i />
            <i />
            {/* Reserved for examples, so it belongs to nobody. */}
            <span>darts.example</span>
          </div>
        ) : null}
        <div className="device-screen">{children}</div>
      </div>
      {kind === 'laptop' || kind === 'tv' ? <div className="device-stand" aria-hidden="true" /> : null}
    </div>
  )
}
