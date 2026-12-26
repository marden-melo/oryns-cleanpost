import {
  advise,
  CREDENTIAL,
  DECLARE,
  htmlReport,
  type Answers,
  type Declaration,
  type Inspection,
  type LabelOutlook,
  type NetworkId,
  type Report,
} from 'oryns-cleanpost'
import { useEffect, useRef, useState } from 'react'
import { cleanFile, inspectFile, warmUp } from './engine.ts'
import { Scene, type Pin } from './Scene.tsx'
import { Check } from './ui.tsx'

const MAX_MB = 500
const ACCEPT = '.jpg,.jpeg,.png,.webp,.heic,.heif,.avif,.mp4,.mov,image/*,video/mp4,video/quicktime'

interface Item {
  id: string
  file: File
  url: string
  inspection?: Inspection
  error?: string
  answers: Answers
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const unique = <T,>(list: T[]) => [...new Set(list)]
const sentence = (text: string) => text.replace(/^./, (letter) => letter.toUpperCase())

/* The example on the first screen */

interface Example {
  file: string
  tab: string
  alt: string
  label: LabelOutlook
  left: Pin[]
  right: Pin[]
  story: string
}

const EXAMPLES: Example[] = [
  {
    file: 'gerador.jpg',
    tab: 'Criada por IA',
    alt: 'Frasco âmbar de sérum e pote de creme sobre uma pedra clara, com sol de janela',
    label: 'likely',
    left: [
      { text: 'Criada por IA', tone: 'wait' },
      { text: 'Gerador de exemplo' },
      { text: 'Credencial C2PA íntegra', tone: 'ok' },
    ],
    right: [
      { text: 'Instagram: declare', tone: 'wait' },
      { text: 'TikTok: declare', tone: 'wait' },
      { text: 'LinkedIn: recomendado' },
    ],
    story:
      'O arquivo guarda uma credencial de IA. O Instagram lê essa marca e põe o rótulo sozinho.',
  },
  {
    file: 'editada.jpg',
    tab: 'Editada com IA',
    alt: 'Xícara azul de café sobre uma mesa de madeira',
    label: 'discreet',
    left: [
      { text: 'Editada com IA', tone: 'wait' },
      { text: 'Editor de exemplo' },
      { text: 'Credencial C2PA íntegra', tone: 'ok' },
    ],
    right: [
      { text: 'Instagram: só em Opções' },
      { text: 'TikTok: rótulo possível', tone: 'wait' },
      { text: 'LinkedIn: ícone de credencial' },
    ],
    story: 'Um retoque com IA deixou a marca. No Instagram ela fica dentro do menu, fora do post.',
  },
  {
    file: 'com-local.jpg',
    tab: 'Foto comum',
    alt: 'Tigela azul com laranjas sobre uma toalha de linho',
    label: 'none',
    left: [
      { text: 'Sem sinal de IA', tone: 'ok' },
      { text: 'Mostra onde foi tirada', tone: 'wait' },
      { text: 'Nome do autor', tone: 'wait' },
    ],
    right: [
      { text: 'Instagram: não precisa', tone: 'ok' },
      { text: 'TikTok: não declare', tone: 'ok' },
      { text: 'LinkedIn: não precisa', tone: 'ok' },
    ],
    story:
      'Nada de IA aqui, mas o arquivo entrega o local e o autor. Dá para tirar antes de postar.',
  },
]

function Welcome({ onPick, onFiles }: { onPick: () => void; onFiles: (files: File[]) => void }) {
  const [index, setIndex] = useState(0)
  const example = EXAMPLES[index]!
  const open = async () => {
    const response = await fetch(`./exemplos/${example.file}`)
    onFiles([new File([await response.blob()], example.file, { type: 'image/jpeg' })])
  }
  return (
    <>
      <div className="wrap hero">
        <div>
          <p className="kicker plain">
            <i /> Para fotos e vídeos de redes sociais
          </p>
          <h1>Saiba antes de publicar se o post vai ganhar o rótulo de IA.</h1>
        </div>
        <div>
          <p className="lead">
            O CleanPost lê a foto ou o vídeo, mostra quem gravou a marca de IA e diz o que declarar
            em cada rede. Também tira local, autor e outros dados privados.
          </p>
          <div className="actions">
            <button
              type="button"
              className="button"
              onClick={onPick}
              onPointerEnter={warmUp}
              onFocus={warmUp}
            >
              Conferir um arquivo
            </button>
            <a className="button ghost" href="#redes">
              Ver as regras
            </a>
          </div>
          <p className="note">
            Grátis e sem cadastro. O arquivo não sai do seu computador.{' '}
            <a href="#privacidade">Ver como funciona</a>
          </p>
        </div>
      </div>
      <div className="frame">
        <div className="switch" role="group" aria-label="Exemplo">
          {EXAMPLES.map(({ tab }, at) => (
            <button
              key={tab}
              type="button"
              aria-pressed={at === index}
              onClick={() => setIndex(at)}
            >
              {tab}
            </button>
          ))}
        </div>
        <Scene
          key={example.file}
          src={`./exemplos/${example.file}`}
          alt={example.alt}
          network="instagram"
          label={example.label}
          left={example.left}
          right={example.right}
        />
        <div className="story">
          <p>{example.story}</p>
          <button type="button" className="textlink" onClick={open}>
            Abrir este exemplo
          </button>
        </div>
        <div className="ask">
          <p className="from">
            <i /> Teste com o seu
          </p>
          <p>Solte a foto ou o vídeo em qualquer lugar desta página.</p>
          <button
            type="button"
            className="button small"
            onClick={onPick}
            onPointerEnter={warmUp}
            onFocus={warmUp}
          >
            Escolher arquivo
          </button>
        </div>
      </div>
    </>
  )
}

/* The result */

function Choice<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string
  name: string
  value: T | undefined
  options: [T, string][]
  onChange: (value: T) => void
}) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="choices">
        {options.map(([option, label]) => (
          <label key={option}>
            <input
              type="radio"
              name={name}
              checked={value === option}
              onChange={() => onChange(option)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

const YES_NO: ['yes' | 'no', string][] = [
  ['yes', 'Sim'],
  ['no', 'Não'],
]
const toWord = (value: boolean | undefined) =>
  value === undefined ? undefined : value ? 'yes' : 'no'

const TONE: Record<Declaration, Pin['tone']> = {
  required: 'wait',
  ask: undefined,
  recommended: undefined,
  'not-required': 'ok',
  'do-not': 'ok',
}

const LEVEL = {
  created: 'Criado por IA',
  composite: 'Tem uma parte de IA',
  edited: 'Editado com IA',
  none: 'Sem sinal de IA',
}

function filePins({ level, signals, credential, privateData }: Inspection): Pin[] {
  const hint = level === 'none' && signals.length > 0
  const pins: Pin[] = [
    {
      text: hint ? 'Pistas de um gerador' : LEVEL[level],
      tone: level === 'none' && !hint ? 'ok' : 'wait',
    },
  ]
  const tool = signals.find((signal) => signal.tool)?.tool
  if (tool) pins.push({ text: tool.length > 26 ? `${tool.slice(0, 25)}…` : tool })
  if (credential.state === 'invalid') pins.push({ text: 'Credencial quebrada', tone: 'wait' })
  else if (credential.state === 'trusted' || credential.state === 'valid') {
    pins.push({ text: 'Credencial C2PA íntegra', tone: 'ok' })
  }
  if (privateData.some(({ kind }) => kind === 'location')) {
    pins.push({ text: 'Mostra onde foi feito', tone: 'wait' })
  }
  if (privateData.some(({ kind }) => kind === 'author')) {
    pins.push({ text: 'Nome do autor', tone: 'wait' })
  }
  return pins.slice(0, 5)
}

function Clean({ item }: { item: Item }) {
  const [state, setState] = useState<{ busy?: boolean; text?: string; error?: string }>({})
  const { privateData, credential } = item.inspection!
  const run = async () => {
    setState({ busy: true })
    try {
      const { bytes, removed, notes, after } = await cleanFile(item.file)
      const name = item.file.name.includes('.') ? item.file.name : `${item.file.name}.jpg`
      const dot = name.lastIndexOf('.')
      save(
        new Blob([bytes], { type: after.mimeType }),
        `${name.slice(0, dot)}.limpo${name.slice(dot)}`,
      )
      const gone = unique(removed.map(({ label }) => label.toLowerCase())).join(', ')
      setState({ text: [`Baixado. Saiu: ${gone}.`, ...notes].join(' ') })
    } catch (error) {
      setState({ error: (error as Error).message })
    }
  }
  if (!privateData.length) {
    return (
      <div className="card">
        <h3>Dados privados</h3>
        <p className="tick">
          <Check /> Não achamos local, aparelho, autor nem data neste arquivo.
        </p>
      </div>
    )
  }
  return (
    <div className="card">
      <h3>Dados privados</h3>
      <p>Quem baixar este arquivo consegue ver isto.</p>
      <dl className="rows">
        {privateData.map(({ label, detail }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>
      {credential.state !== 'none' ? (
        <p>
          O arquivo tem uma credencial C2PA, e limpar quebraria a assinatura. Exporte de novo no
          programa de origem, com a localização desligada.
        </p>
      ) : (
        <>
          <button type="button" className="button small" onClick={run} disabled={state.busy}>
            {state.busy ? 'Limpando…' : 'Baixar sem esses dados'}
          </button>
          <p className="note">O que o arquivo diz sobre IA continua nele.</p>
        </>
      )}
      <p role="status" className={state.error ? 'problem' : 'note'}>
        {state.error ?? state.text}
      </p>
    </div>
  )
}

function Networks({
  report,
  current,
  onPick,
}: {
  report: Report
  current: NetworkId
  onPick: (network: NetworkId) => void
}) {
  const shown = report.networks.filter(({ applies }) => applies)
  const advice = shown.find(({ network }) => network === current) ?? shown[0]!
  return (
    <>
      <div className="picker">
        <div className="list" role="group" aria-label="Redes">
          {shown.map(({ network, name, declaration }) => (
            <button
              key={network}
              type="button"
              aria-pressed={network === advice.network}
              onClick={() => onPick(network)}
            >
              {name}
              <span className={`state is-${declaration}`}>
                {DECLARE[declaration].toLowerCase()}
              </span>
            </button>
          ))}
        </div>
        <div className="panel" role="region" aria-label={advice.name} aria-live="polite">
          <h3>{advice.declarationText}</h3>
          <div className="columns">
            <div>
              <h4>Rótulo automático</h4>
              <p>{advice.labelText}</p>
            </div>
            {advice.field.value && (
              <div>
                <h4 className="amber">Onde declarar</h4>
                <p>{advice.where}</p>
              </div>
            )}
          </div>
          {(advice.field.api || advice.field.metricool) && (
            <dl className="rows">
              {advice.field.api && (
                <div>
                  <dt>Campo na API</dt>
                  <dd>{advice.field.api}</dd>
                </div>
              )}
              {advice.field.metricool && (
                <div>
                  <dt>Campo no Metricool</dt>
                  <dd>{advice.field.metricool}</dd>
                </div>
              )}
            </dl>
          )}
          {advice.stale && (
            <p className="problem">
              Esta regra foi revisada há mais de 4 meses. Confira na fonte antes de confiar.
            </p>
          )}
        </div>
      </div>
      {shown.length < report.networks.length && (
        <p className="note">O YouTube não aparece porque só recebe vídeo.</p>
      )}
    </>
  )
}

/** The answer in plain text, to paste in a chat with who will publish. */
function inWords(name: string, report: Report): string {
  const lines = report.networks
    .filter(({ applies }) => applies)
    .map((advice) => `${advice.name}: ${DECLARE[advice.declaration].toLowerCase()}`)
  return [name, report.summary, '', ...lines].join('\n')
}

function CopyAnswer({ text }: { text: string }) {
  const [state, setState] = useState('Copiar resposta')
  return (
    <button
      type="button"
      className="button small"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => {
            setState('Copiado')
            setTimeout(() => setState('Copiar resposta'), 2000)
          },
          () => setState('O navegador não deixou copiar'),
        )
      }
    >
      <span aria-live="polite">{state}</span>
    </button>
  )
}

/** Every file at a glance, with one report for all of them. */
function Batch({ items, onOpen }: { items: Item[]; onOpen: (id: string) => void }) {
  const read = items.flatMap((item) =>
    item.inspection
      ? [{ id: item.id, name: item.file.name, report: advise(item.inspection, item.answers) }]
      : [],
  )
  const reading = items.filter(({ inspection, error }) => !inspection && !error).length
  const open = read.filter(({ report }) => !report.answers.ai).length
  return (
    <section className="wrap batch" aria-labelledby="lote">
      <h2 id="lote">Seus {items.length} arquivos</h2>
      <ul>
        {items.map((item) => {
          const report = read.find(({ id }) => id === item.id)?.report
          const declare = report?.networks
            .filter(({ applies, declaration }) => applies && declaration === 'required')
            .map(({ name }) => name)
          return (
            <li key={item.id}>
              <button type="button" onClick={() => onOpen(item.id)}>
                {item.file.name}
              </button>
              <span className={declare?.length ? 'state is-required' : 'state'}>
                {item.error
                  ? 'não abriu'
                  : !report
                    ? 'lendo'
                    : !report.answers.ai
                      ? 'falta responder'
                      : declare?.length
                        ? `declare em ${declare.join(', ')}`
                        : 'não precisa declarar'}
              </span>
            </li>
          )
        })}
      </ul>
      <div className="actions">
        <button
          type="button"
          className="button ghost small"
          disabled={reading > 0 || !read.length}
          onClick={() =>
            save(new Blob([htmlReport(read)], { type: 'text/html' }), 'cleanpost.relatorio.html')
          }
        >
          Baixar relatório de todos
        </button>
        {open > 0 && (
          <p className="note">
            Falta responder {open} de {items.length}.
          </p>
        )}
      </div>
    </section>
  )
}

function Result({
  item,
  many,
  onAnswers,
  onAll,
}: {
  item: Item
  many: boolean
  onAnswers: (answers: Answers) => void
  onAll: () => void
}) {
  const [network, setNetwork] = useState<NetworkId>('instagram')
  const inspection = item.inspection!
  const { answers } = item
  const report = advise(inspection, answers)
  const shown = report.networks.filter(({ applies }) => applies)
  const current = shown.find((advice) => advice.network === network) ?? shown[0]!
  const usesAi = answers.ai === 'created' || answers.ai === 'edited'
  const { credential } = inspection
  const set = (change: Answers) => onAnswers({ ...answers, ...change })

  return (
    <>
      <div className="wrap verdict">
        <h2>{report.summary}</h2>
        <ul className="ticks">
          {inspection.signals.map(({ text, tool, channel, value }) => (
            <li key={`${channel}${value}${tool}`}>
              {text}
              {tool && ` Quem gravou: ${tool}.`}
            </li>
          ))}
          <li>
            {sentence(CREDENTIAL[credential.state])}
            {credential.signer && ` (${credential.signer})`}. {credential.problems.join(' ')}
          </li>
        </ul>
      </div>

      <div className="frame">
        <Scene
          src={item.url}
          video={inspection.mimeType.startsWith('video/')}
          alt={item.file.name}
          network={current.network}
          label={current.label}
          left={filePins(inspection)}
          right={shown.slice(0, 5).map(({ name, declaration }) => ({
            text: `${name}: ${DECLARE[declaration].toLowerCase()}`,
            tone: TONE[declaration],
          }))}
        />
        <div className="ask wide">
          <p className="from">
            <i /> {answers.ai ? 'Suas respostas' : 'Falta você responder'}
          </p>
          {inspection.level !== 'none' && !answers.ai && (
            <p className="suggestion">
              <span>
                Pelo arquivo, a IA{' '}
                {inspection.level === 'created' ? 'criou o conteúdo' : 'editou uma parte'}.
              </span>
              <button
                type="button"
                className="button small"
                onClick={() => set({ ai: inspection.level === 'created' ? 'created' : 'edited' })}
              >
                Confirmar
              </button>
            </p>
          )}
          <Choice
            legend="Como a IA participou?"
            name="ai"
            value={answers.ai}
            options={[
              ['created', 'Criou o conteúdo'],
              ['edited', 'Editou uma parte importante'],
              ['minor', 'Só um retoque pequeno'],
              ['none', 'Não usei IA'],
            ]}
            onChange={(ai) => set({ ai })}
          />
          {usesAi && (
            <Choice
              legend="Dá para confundir com algo real?"
              name="realistic"
              value={toWord(answers.realistic)}
              options={YES_NO}
              onChange={(value) => set({ realistic: value === 'yes' })}
            />
          )}
          {usesAi && answers.realistic && (
            <Choice
              legend="Mostra uma pessoa feita por IA?"
              name="person"
              value={toWord(answers.aiPerson)}
              options={YES_NO}
              onChange={(value) => set({ aiPerson: value === 'yes' })}
            />
          )}
          {many && answers.ai && (
            <button type="button" className="textlink" onClick={onAll}>
              Usar estas respostas em todos os arquivos
            </button>
          )}
        </div>
      </div>

      <div className="wrap answer">
        {report.conflict && (
          <div className="card conflict">
            <h3>O arquivo e sua resposta não combinam</h3>
            <p>{report.conflict.text}</p>
            <ol className="stair">
              {report.conflict.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        )}
        <div className="heading">
          <h2>O que fazer em cada rede</h2>
          {answers.ai && <CopyAnswer text={inWords(item.file.name, report)} />}
        </div>
        <Networks report={report} current={current.network} onPick={setNetwork} />
        <div className="pair">
          <Clean key={item.id} item={item} />
          <div className="card">
            <h3>O que não dá para ver daqui</h3>
            {inspection.notChecked.map((text) => (
              <p key={text}>{text}</p>
            ))}
            <button
              type="button"
              className="button ghost small"
              onClick={() =>
                save(
                  new Blob([htmlReport([{ name: item.file.name, report }])], { type: 'text/html' }),
                  `${item.file.name}.relatorio.html`,
                )
              }
            >
              Baixar relatório
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

export function Checker() {
  const [items, setItems] = useState<Item[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const change = (id: string, part: Partial<Item>) =>
    setItems((all) => all.map((item) => (item.id === id ? { ...item, ...part } : item)))

  const add = (files: File[]) => {
    if (!files.length) return
    const added = files.map<Item>((file) => ({
      id: crypto.randomUUID(),
      file,
      url: URL.createObjectURL(file),
      answers: {},
    }))
    setItems((all) => [...all, ...added])
    setActive(added[0]!.id)
    window.scrollTo({ top: 0 })
    for (const { id, file } of added) {
      if (file.size > MAX_MB * 1024 * 1024) {
        change(id, { error: `O arquivo passa de ${MAX_MB} MB. Use o comando do terminal.` })
        continue
      }
      inspectFile(file).then(
        (inspection) => change(id, { inspection }),
        (error: Error) => change(id, { error: error.message }),
      )
    }
  }
  const latest = useRef(add)
  latest.current = add

  useEffect(() => {
    // Tells the Mac app that files can be handed over now.
    document.documentElement.dataset.ready = 'true'
    const over = (event: DragEvent) => {
      event.preventDefault()
      setDragging(true)
    }
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false)
    }
    const drop = (event: DragEvent) => {
      event.preventDefault()
      setDragging(false)
      latest.current([...(event.dataTransfer?.files ?? [])])
    }
    const paste = (event: ClipboardEvent) => latest.current([...(event.clipboardData?.files ?? [])])
    // The Mac app and the button in the header use these events.
    const app = (event: Event) => latest.current((event as CustomEvent<File[]>).detail)
    const pick = () => input.current?.click()
    document.addEventListener('dragover', over)
    document.addEventListener('dragleave', leave)
    document.addEventListener('drop', drop)
    document.addEventListener('paste', paste)
    window.addEventListener('cleanpost:files', app)
    window.addEventListener('cleanpost:pick', pick)
    return () => {
      document.removeEventListener('dragover', over)
      document.removeEventListener('dragleave', leave)
      document.removeEventListener('drop', drop)
      document.removeEventListener('paste', paste)
      window.removeEventListener('cleanpost:files', app)
      window.removeEventListener('cleanpost:pick', pick)
    }
  }, [])

  const remove = (id: string) => {
    const item = items.find((one) => one.id === id)
    if (item) URL.revokeObjectURL(item.url)
    const rest = items.filter((one) => one.id !== id)
    setItems(rest)
    if (active === id) setActive(rest[0]?.id ?? null)
  }

  const current = items.find((item) => item.id === active)
  const pick = () => input.current?.click()

  return (
    <div className="checker" id="conferir">
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(event) => {
          add([...(event.target.files ?? [])])
          event.target.value = ''
        }}
      />
      {!current ? (
        <Welcome onPick={pick} onFiles={add} />
      ) : (
        <>
          <div className="wrap files">
            <h1 className="hidden">Resultado da conferência</h1>
            {items.map((item) => (
              <div key={item.id} className={item === current ? 'file on' : 'file'}>
                <button
                  type="button"
                  aria-current={item === current}
                  onClick={() => setActive(item.id)}
                >
                  {item.file.name}
                </button>
                <button
                  type="button"
                  className="remove"
                  aria-label={`Tirar ${item.file.name} da lista`}
                  onClick={() => remove(item.id)}
                >
                  <svg viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M2 2l8 8M10 2l-8 8" />
                  </svg>
                </button>
              </div>
            ))}
            <button type="button" className="textlink" onClick={pick}>
              Conferir outro arquivo
            </button>
          </div>
          {current.error ? (
            <p role="alert" className="wrap message">
              {current.error}
            </p>
          ) : current.inspection ? (
            <Result
              key={current.id}
              item={current}
              many={items.length > 1}
              onAnswers={(answers) => change(current.id, { answers })}
              onAll={() =>
                setItems((all) => all.map((item) => ({ ...item, answers: current.answers })))
              }
            />
          ) : (
            <p role="status" className="wrap message">
              Lendo o arquivo… Na primeira vez leva alguns segundos.
            </p>
          )}
          {items.length > 1 && (
            <Batch
              items={items}
              onOpen={(id) => {
                setActive(id)
                window.scrollTo({ top: 0 })
              }}
            />
          )}
        </>
      )}
      {dragging && <div className="drop">Solte para conferir</div>}
    </div>
  )
}
