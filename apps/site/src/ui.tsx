import type { ReactNode } from 'react'

export function Mark() {
  return (
    <svg className="mark" viewBox="4 2 55 60" aria-hidden="true">
      <mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
        <path fill="#fff" d="M0 0h64v64H0z" />
        <rect x="0" y="6" width="38" height="25" rx="10" />
        <path
          d="M27 43.5l6.5 6.5L46 37"
          fill="none"
          stroke="#000"
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </mask>
      <rect x="13" y="2" width="46" height="60" rx="14" fill="currentColor" mask="url(#cut)" />
      <rect x="4" y="10" width="30" height="17" rx="6" fill="#ffb547" />
    </svg>
  )
}

export function Check() {
  return (
    <svg className="check" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2.500 8.500l3.500 3.500 7.500-8" />
    </svg>
  )
}

export function Section({
  id,
  number,
  name,
  title,
  lead,
  tone = '',
  split = false,
  children,
}: {
  id?: string
  number: string
  name: string
  title: string
  lead?: ReactNode
  tone?: '' | 'light' | 'deep'
  /** Heading on the left, content on the right. */
  split?: boolean
  children: ReactNode
}) {
  return (
    <section id={id} className={`band ${tone}`}>
      <div className={split ? 'wrap split' : 'wrap'}>
        <div className="head">
          <p className="kicker">
            <b>{number}</b> {name}
          </p>
          <h2>{title}</h2>
          {lead && <p className="lead">{lead}</p>}
        </div>
        {children}
      </div>
    </section>
  )
}
