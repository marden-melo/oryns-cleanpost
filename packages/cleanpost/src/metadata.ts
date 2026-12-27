import ExifReader from 'exifreader'
import { jpegSegments, pngChunks, pngText, videoFields, webpChunks } from './container.ts'
import type { Format, PrivateData, PrivateKind, Signal, SignalLevel } from './types.ts'

const SOURCE_TYPES: Record<string, SignalLevel> = {
  trainedAlgorithmicMedia: 'created',
  compositeWithTrainedAlgorithmicMedia: 'edited',
  compositeSynthetic: 'composite',
}

/** The end of the address, so both http and https, and a trailing slash, work. */
export function sourceType(value: string): { code: string; level: SignalLevel | null } {
  const code =
    value
      .trim()
      .replace(/(?<!\/)\/+$/, '')
      .split(/[/#:]/)
      .pop() ?? ''
  const known = Object.keys(SOURCE_TYPES).find((name) => name.toLowerCase() === code.toLowerCase())
  return known ? { code: known, level: SOURCE_TYPES[known]! } : { code, level: null }
}

function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;|&#34;|&#x22;/gi, '"')
    .replace(/&apos;|&#39;|&#x27;/gi, "'")
    .replace(/&amp;/g, '&')
}

/**
 * Reads one XMP property by its local name, as an attribute or as an element.
 * Each search has only one place to start and to stop, so a hostile file cannot make it slow.
 */
export function xmpValue(xmp: string, name: string): string | null {
  const attribute = new RegExp(`(?<![\\w-])[\\w-]+:${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(
    xmp,
  )
  if (attribute) return unescapeXml(attribute[1] ?? attribute[2] ?? '').trim() || null
  const tidy = (text: string) => unescapeXml(text).replace(/\s+/g, ' ').trim() || null
  for (const open of xmp.matchAll(new RegExp(`<([\\w-]+:${name})\\b([^<>]*)>`, 'g'))) {
    const [tag, full, attributes = ''] = open
    const resource = /rdf:resource\s*=\s*["']([^"']*)["']/.exec(attributes)
    if (resource) return tidy(resource[1]!)
    if (attributes.endsWith('/')) continue
    const start = open.index + tag.length
    const end = xmp.indexOf(`</${full}>`, start)
    return end < 0 ? null : tidy(xmp.slice(start, end).replace(/<[^<>]*>/g, ' '))
  }
  return null
}

/** Whole names only. "Imagen" is also the Spanish word for image, so it needs Google or a version. */
const GENERATORS =
  /(?<![\p{L}\p{N}])(?:midjourney|dall[·.\s-]?e|chatgpt|gpt-image|openai|firefly|stable\s?diffusion\p{L}*|automatic1111|comfyui|invokeai|novelai|leonardo\.?ai|ideogram|higgsfield|runway|kling|sora|veo|google[\w\s]{0,20}\simagen|imagen-\d|gemini|nano banana|flux|seedream|recraft|canva ai|magic media)(?:\s?ai|ml)?(?!\p{L})/iu

const PROMPT_KEYS = [
  'parameters',
  'prompt',
  'workflow',
  'invokeai_metadata',
  'sd-metadata',
  'Dream',
]

/**
 * Generators also hide the prompt in common fields: Stable Diffusion uses the EXIF comment in
 * JPEG and WebP, ComfyUI uses any EXIF text in WebP and the comment in MP4.
 */
function findPrompt(found: Found): { key: string; value: string; by: string } | null {
  for (const key of PROMPT_KEYS) {
    const value = found.text.get(key)
    if (!value) continue
    const by =
      key === 'workflow' || key === 'prompt'
        ? 'ComfyUI'
        : key.startsWith('invoke')
          ? 'InvokeAI'
          : 'Stable Diffusion'
    return { key, value, by }
  }
  for (const [key, value] of [...found.exif, ...found.text]) {
    if (/\bSteps: \d+, (Sampler|Seed|CFG scale|Schedule type): /.test(value)) {
      return { key, value, by: 'Stable Diffusion' }
    }
    if (/^\s*(prompt|workflow):\s*\{/i.test(value) || /"class_type"\s*:/.test(value)) {
      return { key, value, by: 'ComfyUI' }
    }
  }
  return null
}

export interface Metadata {
  xmp: string | null
  /** The Chinese label as it was written. */
  china: string | null
  signals: Signal[]
  privateData: PrivateData[]
}

interface Found {
  xmp: string | null
  text: Map<string, string>
  exif: Map<string, string>
  location: string | null
  /** When a video was made, from its technical header. */
  date: string | null
  hasIptc: boolean
}

/** The EXIF comment starts with 8 bytes naming its encoding. The library does not read UNICODE. */
function decodeComment(data: Uint8Array): string {
  const body = data.subarray(8)
  const isUnicode = String.fromCharCode(...data.subarray(0, 7)) === 'UNICODE'
  // Writers disagree on byte order. In text like a prompt, the zero byte tells which one it is.
  const zeros = body.reduce((sum, byte, index) => sum + (byte ? 0 : index % 2 ? 1 : -1), 0)
  const decoder = new TextDecoder(isUnicode ? (zeros > 0 ? 'utf-16le' : 'utf-16be') : 'utf-8')
  return decoder.decode(body).replaceAll('\0', '').trim()
}

function readImage(bytes: Uint8Array): Pick<Found, 'xmp' | 'exif' | 'location' | 'hasIptc'> {
  const exif = new Map<string, string>()
  let tags: ExifReader.ExpandedTags
  try {
    tags = ExifReader.load(bytes.slice().buffer, { expanded: true })
  } catch {
    // The library throws when the image simply has no metadata.
    return { xmp: null, exif, location: null, hasIptc: false }
  }
  for (const group of [tags.exif, tags.iptc]) {
    for (const [name, tag] of Object.entries(group ?? {})) {
      const description = (tag as { description?: unknown }).description
      if (typeof description === 'string' && description.trim()) {
        exif.set(name, description.trim())
      }
    }
  }
  const comment = (tags.exif as { UserComment?: { value?: unknown } } | undefined)?.UserComment
    ?.value
  if (Array.isArray(comment)) {
    const text = decodeComment(Uint8Array.from(comment as number[]))
    if (text) exif.set('UserComment', text)
    else exif.delete('UserComment')
  }
  const raw = (tags.xmp as { _raw?: unknown } | undefined)?._raw
  const { Latitude, Longitude } = tags.gps ?? {}
  return {
    xmp: typeof raw === 'string' ? raw : null,
    exif,
    location:
      Latitude !== undefined && Longitude !== undefined
        ? `${Latitude.toFixed(5)}, ${Longitude.toFixed(5)}`
        : exif.has('GPSLatitude')
          ? 'coordenadas de GPS'
          : null,
    hasIptc: Object.keys(tags.iptc ?? {}).length > 0,
  }
}

async function find(bytes: Uint8Array, format: Format): Promise<Found> {
  if (format === 'mp4' || format === 'mov') {
    const { fields, xmp, date } = videoFields(bytes)
    const text = new Map(fields.map((field) => [field.key, field.value]))
    const place = fields.find(
      ({ key, value }) => value && /\xa9xyz|location\.ISO6709|^loci$/.test(key),
    )
    return {
      xmp: xmp?.value ?? null,
      text,
      exif: new Map(),
      // `loci` is binary, so there is nothing readable to show.
      location: place ? (place.key === 'loci' ? 'local da gravação' : place.value) : null,
      date,
      hasIptc: false,
    }
  }
  const text = format === 'png' ? await pngText(pngChunks(bytes)) : new Map<string, string>()
  // These two only fail on a file that is broken or cut, which could hide what was lost.
  if (format === 'jpeg') jpegSegments(bytes)
  else if (format === 'webp') webpChunks(bytes)
  const image = readImage(bytes)
  return { ...image, xmp: image.xmp ?? text.get('XML:com.adobe.xmp') ?? null, text, date: null }
}

function first(found: Found, exifNames: string[], xmpNames: string[], textNames: string[] = []) {
  for (const name of exifNames) {
    const value = found.exif.get(name)
    if (value) return value
  }
  for (const name of xmpNames) {
    const value = found.xmp && xmpValue(found.xmp, name)
    if (value) return value
  }
  for (const name of textNames) {
    const value = found.text.get(name)
    if (value) return value
  }
  return null
}

const short = (text: string, max = 120) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** The label the Chinese standard GB 45438 asks tools to write: 1 is made by AI. */
export function chinaLabel(found: { xmp: string | null; text: Map<string, string> }) {
  const raw = (found.xmp && xmpValue(found.xmp, 'AIGC')) ?? found.text.get('AIGC') ?? null
  const label = raw && /"?Label"?\s*:\s*"?([123])/.exec(raw)?.[1]
  return raw && label ? { raw, label } : null
}

function readSignals(found: Found): Signal[] {
  const signals: Signal[] = []
  const software = first(
    found,
    ['Software', 'Originating Program'],
    ['CreatorTool'],
    ['Software', '\xa9too', '\xa9swr', 'com.apple.quicktime.software'],
  )
  const system = found.xmp && xmpValue(found.xmp, 'AISystemUsed')
  const tool = system ?? (software ? short(software, 60) : null)

  const declared =
    (found.xmp && xmpValue(found.xmp, 'DigitalSourceType')) ?? found.text.get('DigitalSourceType')
  if (declared) {
    const { code, level } = sourceType(declared)
    if (level) {
      signals.push({
        level,
        channel: 'iptc',
        tool,
        value: code,
        text: {
          created: 'O campo IPTC diz: criado por IA.',
          edited: 'O campo IPTC diz: editado com IA.',
          composite: 'O campo IPTC diz: montagem com alguma parte feita por IA.',
          hint: '',
        }[level],
      })
    }
  }

  const prompt = findPrompt(found)
  const description = first(found, ['ImageDescription'], ['description'], ['Description'])
  const job = description && /\bJob ID:\s*[0-9a-f-]{20,}/i.test(description)
  const china = chinaLabel(found)
  const hint = (value: string, by: string | null, text: string) =>
    signals.push({ level: 'hint', channel: 'generator', tool: by, value, text })
  if (prompt) {
    const by = tool && GENERATORS.test(tool) ? tool : prompt.by
    hint(prompt.key, by, `O arquivo guarda o prompt do gerador, no campo "${prompt.key}".`)
  }
  if (job) hint('Job ID', 'Midjourney', 'A descrição tem o formato que o Midjourney grava.')
  if (china) {
    hint(
      `AIGC ${china.label}`,
      tool,
      china.label === '1'
        ? 'O arquivo traz a marca chinesa de conteúdo feito por IA.'
        : 'O arquivo traz a marca chinesa de possível conteúdo de IA.',
    )
  }
  if (system && !declared) hint(system, system, `O arquivo diz que usou ${short(system, 60)}.`)
  if (!prompt && !job && !system && software && GENERATORS.test(software)) {
    hint(
      short(software, 60),
      short(software, 60),
      `O arquivo foi gravado por ${short(software, 60)}.`,
    )
  }
  return signals
}

function readPrivate(found: Found): PrivateData[] {
  const list: PrivateData[] = []
  const add = (kind: PrivateKind, label: string, detail: string | null) => {
    if (detail) list.push({ kind, label, detail: short(detail) })
  }
  add('location', 'Local', found.location ?? first(found, [], ['GPSLatitude']))
  add(
    'location',
    'Cidade ou lugar',
    first(found, ['City', 'Sub-location'], ['City', 'Location', 'LocationCreated']),
  )
  add(
    'device',
    'Aparelho',
    [
      first(found, ['Make'], ['Make'], ['\xa9mak', 'com.apple.quicktime.make']),
      first(found, ['Model'], ['Model'], ['\xa9mod', 'com.apple.quicktime.model']),
    ]
      .filter(Boolean)
      .join(' '),
  )
  add(
    'device',
    'Número de série',
    first(found, ['BodySerialNumber', 'CameraSerialNumber'], ['SerialNumber', 'BodySerialNumber']),
  )
  add(
    'device',
    'Número de série da lente',
    first(found, ['LensSerialNumber'], ['LensSerialNumber']),
  )
  add('device', 'Nome do computador', first(found, ['HostComputer'], []))
  add(
    'author',
    'Autor',
    first(
      found,
      ['Artist', 'By-line', 'CameraOwnerName', 'XPAuthor'],
      ['creator', 'OwnerName'],
      ['Author', '\xa9ART', 'com.apple.quicktime.author'],
    ),
  )
  add('prompt', 'Prompt', findPrompt(found)?.value ?? first(found, [], ['AIPromptInformation']))
  add(
    'dates',
    'Data e hora',
    first(
      found,
      ['DateTimeOriginal', 'DateTime', 'DateTimeDigitized'],
      ['CreateDate', 'DateCreated', 'ModifyDate'],
      ['\xa9day', 'com.apple.quicktime.creationdate', 'Creation Time'],
    ) ?? found.date,
  )
  if (found.xmp && /<xmpMM:History\b|photoshop:DocumentAncestors/.test(found.xmp)) {
    list.push({
      kind: 'history',
      label: 'Histórico de edição',
      detail: 'passos salvos pelo editor',
    })
  }
  return list
}

export async function readMetadata(bytes: Uint8Array, format: Format): Promise<Metadata> {
  const found = await find(bytes, format)
  return {
    xmp: found.xmp,
    china: chinaLabel(found)?.raw ?? null,
    signals: readSignals(found),
    privateData: readPrivate(found),
  }
}
