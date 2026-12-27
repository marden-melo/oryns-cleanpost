import { MIME, sniff } from './container.ts'
import { readCredential } from './credential.ts'
import { readMetadata } from './metadata.ts'
import { CheckError, type Inspection } from './types.ts'

const NOT_CHECKED = [
  'SynthID e outras marcas invisíveis: só o dono da marca consegue ler.',
  'A detecção própria de cada rede, que olha a imagem e não o arquivo.',
]

export async function inspect(
  bytes: Uint8Array,
  options: { withXmp: true },
): Promise<{ inspection: Inspection; xmp: string | null; china: string | null }>
export async function inspect(bytes: Uint8Array): Promise<Inspection>
export async function inspect(bytes: Uint8Array, options?: { withXmp: true }) {
  const format = sniff(bytes)
  if (!format) {
    throw new CheckError(
      'unsupported',
      'Formato não reconhecido. Use JPEG, PNG, WebP, HEIC, AVIF, MP4 ou MOV.',
    )
  }
  let metadata: Awaited<ReturnType<typeof readMetadata>>
  try {
    metadata = await readMetadata(bytes, format)
  } catch {
    throw new CheckError('unreadable', 'O arquivo está incompleto ou corrompido.')
  }
  const { credential, signals } = await readCredential(bytes, MIME[format])
  const all = [...signals, ...metadata.signals]
  const inspection: Inspection = {
    format,
    mimeType: MIME[format],
    size: bytes.length,
    level:
      (['created', 'composite', 'edited'] as const).find((level) =>
        all.some((signal) => signal.level === level),
      ) ?? 'none',
    signals: all,
    credential,
    privateData: metadata.privateData,
    notChecked: NOT_CHECKED,
  }
  return options ? { inspection, xmp: metadata.xmp, china: metadata.china } : inspection
}
