import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

const base = (size: number): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
})

export function IconHome({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M3 10.5L12 3l9 7.5" />
      <path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5" />
    </svg>
  )
}

export function IconPlay({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** A dart: a visit entered dart by dart. */
export function IconDart({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M3 21l11-11" />
      <path d="M8.5 15.5l3-3" strokeWidth={4} />
      <path d="M14 10l.6-4.2L18.2 2.4l.6 2.8 2.8.6-3.4 3.6z" />
    </svg>
  )
}

export function IconTraining({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M13 3L4 14h7l-1 7 9-11h-7l1-7z" />
    </svg>
  )
}

export function IconStats({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M4 20V12" />
      <path d="M10 20V6" />
      <path d="M16 20v-9" />
      <path d="M22 20V4" />
    </svg>
  )
}

export function IconHistory({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  )
}

export function IconTrophy({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M7 4h10v6a5 5 0 0 1-10 0z" />
      <path d="M7 6H4v1a4 4 0 0 0 3.5 4" />
      <path d="M17 6h3v1a4 4 0 0 1-3.5 4" />
      <path d="M12 15v5" />
      <path d="M8 20h8" />
    </svg>
  )
}

export function IconPlayers({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <circle cx="17.5" cy="9.5" r="2.5" />
      <path d="M17.5 14.5a4.5 4.5 0 0 1 4 4.5" />
    </svg>
  )
}

export function IconProfile({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20a8 8 0 0 1 16 0" />
    </svg>
  )
}

export function IconAdmin({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 3l7.5 3v6c0 4.5-3.2 7.8-7.5 9-4.3-1.2-7.5-4.5-7.5-9V6L12 3z" />
      <path d="M9.5 12l2 2 3.5-4" />
    </svg>
  )
}

export function IconBook({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 6.5C10.3 5 7.6 4.5 4 4.5v13.5c3.6 0 6.3.5 8 2 1.7-1.5 4.4-2 8-2V4.5c-3.6 0-6.3.5-8 2z" />
      <path d="M12 6.5V20" />
    </svg>
  )
}

export function IconRedo({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </svg>
  )
}

export function IconUndo({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  )
}

export function IconKeypad({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      {[5.5, 12, 18.5].map((y) =>
        [5.5, 12, 18.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.9" fill="currentColor" stroke="none" />),
      )}
    </svg>
  )
}

export function IconBackspace({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M21 6H9l-6 6 6 6h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1z" />
      <path d="M12 9.5l5 5" />
      <path d="M17 9.5l-5 5" />
    </svg>
  )
}

export function IconChevronLeft({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  )
}

export function IconChevronRight({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M9 18l6-6-6-6" />
    </svg>
  )
}

export function IconClose({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M18 6L6 18" />
      <path d="M6 6l12 12" />
    </svg>
  )
}

export function IconPlus({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  )
}

export function IconShuffle({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M16 3h5v5" />
      <path d="M4 20L21 3" />
      <path d="M21 16v5h-5" />
      <path d="M15 15l6 6" />
      <path d="M4 4l5 5" />
    </svg>
  )
}

export function IconArrowUp({ size = 18, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 19V5" />
      <path d="M6 11l6-6 6 6" />
    </svg>
  )
}

export function IconMore({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconCopy({ size = 18, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

export function IconExpand({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  )
}

export function IconCheck({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  )
}

export function IconSpeaker({ size = 20, off = false, ...p }: IconProps & { off?: boolean }) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" />
      <path d={off ? 'm16 9.5 5 5m0-5-5 5' : 'M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11'} />
    </svg>
  )
}

/** A speech bubble: what the players of a remote match write to each other. */
export function IconChat({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 4c5 0 9 3.3 9 7.5S17 19 12 19c-1 0-2-.1-2.9-.4L4 21l1.3-4.1C3.9 15.5 3 13.6 3 11.5 3 7.3 7 4 12 4z" />
      <path d="M8 11.5h.01M12 11.5h.01M16 11.5h.01" strokeWidth={2.4} />
    </svg>
  )
}

export function IconSend({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 20V5" />
      <path d="M5.5 11.5L12 5l6.5 6.5" />
    </svg>
  )
}

export function IconDownload({ size = 18, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 3v12" />
      <path d="M7 10l5 5 5-5" />
      <path d="M4 19h16" />
    </svg>
  )
}

export function IconTrash({ size = 18, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M4 7h16" />
      <path d="M9 7V4h6v3" />
      <path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" />
    </svg>
  )
}

export function IconSync({ size = 18, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M21 12a9 9 0 0 0-15.5-6.3L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 15.5 6.3L21 16" />
      <path d="M21 21v-5h-5" />
    </svg>
  )
}

export function IconOffline({ size = 18, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M2 2l20 20" />
      <path d="M8.5 16.5a5 5 0 0 1 7 0" />
      <path d="M5 13a10 10 0 0 1 5.2-2.6" />
      <path d="M15.4 10.6A10 10 0 0 1 19 13" />
      <circle cx="12" cy="19.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconFilter({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M4 7h16M7 12h10M10 17h4" />
    </svg>
  )
}

/** Same drawing as public/brand/icon.svg. */
export function IconCalendar({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 2.8v4M16 2.8v4" />
    </svg>
  )
}

export function IconChevronDown({ size = 20, ...p }: IconProps) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

export type Topic = 'scoring' | 'finish' | 'training' | 'games'

const PARTS: Topic[] = ['scoring', 'finish', 'games', 'training']

/** The ring of the logo with one part lit: scoring at the top, then clockwise finish, games and training. */
export function TopicMark({ topic, size = 18 }: { topic: Topic; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" strokeWidth={4.4} className={`topic topic-${topic}`} aria-hidden="true">
      {PARTS.map((part, i) => (
        <path
          key={part}
          d="M5.19 5.19a6.8 6.8 0 0 1 9.62 0"
          transform={`rotate(${i * 90} 10 10)`}
          stroke={part === topic ? 'currentColor' : 'var(--border-strong)'}
          strokeOpacity={part === topic ? 1 : 0.45}
          strokeDasharray="8.9 20"
          strokeDashoffset={-0.9}
        />
      ))}
    </svg>
  )
}

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <rect width="512" height="512" rx="112" fill="var(--brand-bg)" />
      <path d="M342.26 92.71A190 190 0 0 1 256.00 452.00L256.00 374.00A112 112 0 0 0 306.85 162.21Z" fill="var(--brand-1)" />
      <path d="M256.00 452.00A190 190 0 0 1 66.00 262.00L144.00 262.00A112 112 0 0 0 256.00 374.00Z" fill="var(--brand-2)" />
      <path d="M66.00 262.00A190 190 0 0 1 169.74 92.71L205.15 162.21A112 112 0 0 0 144.00 262.00Z" fill="var(--brand-3)" />
      <path d="M301.40 172.90L346.80 83.80" stroke="var(--brand-bg)" strokeWidth="14" />
      <path d="M256.00 362.00L256.00 462.00" stroke="var(--brand-bg)" strokeWidth="14" />
      <path d="M156.00 262.00L56.00 262.00" stroke="var(--brand-bg)" strokeWidth="14" />
      <path d="M210.60 172.90L165.20 83.80" stroke="var(--brand-bg)" strokeWidth="14" />
      <path d="M177.88 52.48A218 218 0 0 1 334.12 52.48L296.14 151.44A112 112 0 0 0 215.86 151.44Z" fill="var(--brand-top)" />
      <circle cx="256" cy="262" r="58" fill="var(--brand-bull)" />
    </svg>
  )
}
