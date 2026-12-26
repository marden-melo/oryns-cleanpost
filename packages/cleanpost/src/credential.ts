import init, { WasmReader } from '@contentauth/c2pa-wasm'
import { sourceType } from './metadata.ts'
import { TRUST_LIST } from './trust.ts'
import type { Credential, Signal, SignalLevel } from './types.ts'

interface Action {
  action?: string
  digitalSourceType?: string
  softwareAgent?: string | { name?: string }
}

export interface Manifest {
  claim_generator?: string
  claim_generator_info?: { name?: string }[]
  signature_info?: { issuer?: string; common_name?: string; time?: string }
  assertions?: { label: string; data?: { actions?: Action[] } }[]
  ingredients?: { title?: string; relationship?: string; active_manifest?: string }[]
}

export interface ManifestStore {
  active_manifest?: string
  manifests?: Record<string, Manifest>
  validation_state?: string
  validation_results?: { activeManifest?: { failure?: { code: string }[] } }
}

const SETTINGS = JSON.stringify({
  trust: { trust_anchors: TRUST_LIST },
  // Reading a file must never make a request to an address written inside it.
  verify: { verify_trust: true, remote_manifest_fetch: false },
})

type Source = BufferSource | string | URL

let findSource: (() => Promise<Source>) | undefined
let ready: Promise<void> | undefined

/** Node reads the engine from disk. A browser finds it by itself, next to the script. */
export function setEngineSource(find: () => Promise<Source>): void {
  findSource = find
}

/** Loads the C2PA engine once. Safe to call early, to warm it up. */
export function loadEngine(source?: Source): Promise<void> {
  ready ??= (async () => {
    const module = source ?? (await findSource?.())
    await init(module === undefined ? (undefined as never) : { module_or_path: module })
  })()
  ready.catch(() => {
    ready = undefined
  })
  return ready
}

const NONE: Credential = {
  state: 'none',
  signer: null,
  generator: null,
  signedAt: null,
  problems: [],
}

function generatorOf(manifest: Manifest): string | null {
  const name =
    manifest.claim_generator_info?.[0]?.name ?? manifest.claim_generator?.split(/[/\s]/)[0]
  return name?.replace(/_/g, ' ').trim() || null
}

function agentOf(action: Action): string | null {
  const agent = action.softwareAgent
  return (typeof agent === 'string' ? agent : agent?.name) || null
}

const RANK: Record<SignalLevel, number> = { created: 3, composite: 2, edited: 1, hint: 0 }

/** Walks the history of the file. An AI original stays an AI original after edits. */
export function readManifests(store: ManifestStore): Signal[] {
  const best = new Map<string, Signal>()
  const seen = new Set<string>()

  const add = (level: SignalLevel, tool: string | null, value: string, part: string | null) => {
    const from = part ? ` em "${part}", usado neste arquivo` : ''
    const signal: Signal = {
      level,
      channel: 'c2pa',
      tool,
      value,
      text: {
        created: `A credencial C2PA registra criação por IA${from}.`,
        edited: `A credencial C2PA registra edição com IA${from}.`,
        composite: `A credencial C2PA registra uma parte feita por IA${from}.`,
        hint: '',
      }[level],
    }
    const key = `${tool}`
    const known = best.get(key)
    if (!known || RANK[level] > RANK[known.level]) best.set(key, signal)
  }

  const walk = (
    label: string | undefined,
    role: 'self' | 'parent' | 'part',
    part: string | null,
  ) => {
    if (!label || seen.has(label)) return
    seen.add(label)
    const manifest = store.manifests?.[label]
    if (!manifest) return
    const actions = (manifest.assertions ?? [])
      .filter((item) => /^c2pa\.actions(\.v\d+)?(__\d+)?$/.test(item.label))
      .flatMap((item) => item.data?.actions ?? [])
    for (const action of actions) {
      if (!action.digitalSourceType) continue
      const { code, level } = sourceType(action.digitalSourceType)
      if (!level) continue
      const whole = action.action === 'c2pa.created' && level === 'created'
      add(
        role === 'part' ? 'composite' : whole ? 'created' : level === 'created' ? 'edited' : level,
        agentOf(action) ?? generatorOf(manifest),
        code,
        part,
      )
    }
    for (const ingredient of manifest.ingredients ?? []) {
      // `inputTo` is a reference given to a generator, not something shown in the result.
      if (ingredient.relationship === 'inputTo') continue
      const parent = ingredient.relationship === 'parentOf' && role !== 'part'
      walk(
        ingredient.active_manifest,
        parent ? 'parent' : 'part',
        parent ? part : (ingredient.title ?? part),
      )
    }
  }
  walk(store.active_manifest, 'self', null)
  return [...best.values()].sort((a, b) => RANK[b.level] - RANK[a.level])
}

const PROBLEMS: [RegExp, string][] = [
  [/dataHash|bmffHash|boxesHash|hash/i, 'O arquivo mudou depois de assinado.'],
  [/claimSignature|signature/i, 'A assinatura não confere.'],
  [/signingCredential\.(expired|revoked|invalid)/, 'O certificado de quem assinou não vale mais.'],
]

export function describe(store: ManifestStore): Credential {
  const active = store.manifests?.[store.active_manifest ?? '']
  if (!active) return NONE
  const codes = (store.validation_results?.activeManifest?.failure ?? []).map(({ code }) => code)
  const problems = codes
    .filter((code) => code !== 'signingCredential.untrusted')
    .map((code) => PROBLEMS.find(([pattern]) => pattern.test(code))?.[1] ?? `Falha: ${code}.`)
  return {
    state:
      store.validation_state === 'Trusted'
        ? 'trusted'
        : store.validation_state === 'Valid'
          ? 'valid'
          : 'invalid',
    signer: active.signature_info?.common_name ?? active.signature_info?.issuer ?? null,
    generator: generatorOf(active),
    signedAt: active.signature_info?.time ?? null,
    problems: [...new Set(problems)],
  }
}

export async function readCredential(
  bytes: Uint8Array,
  mimeType: string,
): Promise<{ credential: Credential; signals: Signal[] }> {
  await loadEngine()
  let reader: WasmReader
  try {
    reader = await WasmReader.fromBytes(mimeType, bytes, SETTINGS)
  } catch (error) {
    const message = String((error as Error)?.message ?? error)
    if (/JumbfNotFound|ProvenanceMissing/.test(message)) return { credential: NONE, signals: [] }
    if (/RemoteManifest/.test(message)) {
      return { credential: { ...NONE, state: 'remote' }, signals: [] }
    }
    return {
      credential: { ...NONE, state: 'invalid', problems: ['A credencial está quebrada.'] },
      signals: [],
    }
  }
  try {
    const store = JSON.parse(reader.json()) as ManifestStore
    return { credential: describe(store), signals: readManifests(store) }
  } finally {
    reader.free()
  }
}
