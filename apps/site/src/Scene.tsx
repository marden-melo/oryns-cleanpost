import { RULES, type LabelOutlook, type NetworkId } from 'oryns-cleanpost'
import type { ReactNode } from 'react'

const LABEL_NAME: Record<NetworkId, string> = {
  instagram: 'Conteúdo de IA',
  facebook: 'Conteúdo de IA',
  threads: 'Conteúdo de IA',
  tiktok: 'Gerado por IA',
  youtube: 'Conteúdo alterado ou sintético',
  linkedin: 'Credenciais de conteúdo',
  pinterest: 'Modificado por IA',
  x: 'Made with AI',
}

export interface Pin {
  text: string
  /** Amber when the pin needs the person, green when all is well. */
  tone?: 'wait' | 'ok' | undefined
}

function Pins({ side, pins }: { side: 'left' | 'right'; pins: Pin[] }) {
  return (
    <ul className={`pins ${side}`}>
      {pins.map(({ text, tone }) => (
        <li key={text}>
          <span className="pin">
            <i className={tone} />
            {text}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The post as it would look, with what the file says on the left and the networks on the right. */
export function Scene({
  src,
  video,
  alt,
  network,
  label,
  left,
  right,
  children,
}: {
  src: string
  video?: boolean
  alt: string
  network: NetworkId
  label: LabelOutlook
  left: Pin[]
  right: Pin[]
  children?: ReactNode
}) {
  const name = RULES.find(({ id }) => id === network)!.name
  return (
    <div className="scene">
      <div className="stage">
        <Pins side="left" pins={left} />
        <figure className="post">
          <div className="post-top">
            <span className="avatar" aria-hidden="true" />
            <div>
              <strong>Sua marca</strong>
              {label === 'likely' ? (
                <span className="tag">{LABEL_NAME[network]}</span>
              ) : label === 'possible' ? (
                <span className="tag maybe">{LABEL_NAME[network]}?</span>
              ) : (
                <span className="place">agora há pouco</span>
              )}
            </div>
            <span className="dots" aria-hidden="true" />
            {label === 'discreet' && <span className="tag menu">{LABEL_NAME[network]}</span>}
          </div>
          {video ? (
            <video src={src} controls muted playsInline aria-label={alt} />
          ) : (
            <img src={src} alt={alt} />
          )}
          <figcaption>Simulação no {name}</figcaption>
        </figure>
        <Pins side="right" pins={right} />
      </div>
      {children}
    </div>
  )
}
