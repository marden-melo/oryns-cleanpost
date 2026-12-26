export type Format = 'jpeg' | 'png' | 'webp' | 'heic' | 'avif' | 'mp4' | 'mov'

export type NetworkId =
  'instagram' | 'facebook' | 'threads' | 'tiktok' | 'youtube' | 'linkedin' | 'pinterest' | 'x'

/** What a signal says about the content. `hint` is evidence outside the official fields. */
export type SignalLevel = 'created' | 'composite' | 'edited' | 'hint'

export interface Signal {
  level: SignalLevel
  channel: 'c2pa' | 'iptc' | 'generator'
  /** The program that wrote it, when the file says so. */
  tool: string | null
  /** The raw value found, such as `trainedAlgorithmicMedia`. */
  value: string
  text: string
}

export interface Credential {
  /**
   * `trusted`: intact and signed by someone on the official C2PA list.
   * `valid`: intact, but the signer is not on that list.
   * `invalid`: the file changed after it was signed, or the credential is broken.
   * `remote`: the file only points to a credential on a server, which is never fetched.
   */
  state: 'none' | 'trusted' | 'valid' | 'invalid' | 'remote'
  signer: string | null
  generator: string | null
  signedAt: string | null
  problems: string[]
}

export type PrivateKind = 'location' | 'device' | 'author' | 'prompt' | 'dates' | 'history'

export interface PrivateData {
  kind: PrivateKind
  label: string
  detail: string
}

export interface Inspection {
  format: Format
  mimeType: string
  size: number
  /** The strongest official signal, or `none`. Hints do not count here. */
  level: 'created' | 'composite' | 'edited' | 'none'
  signals: Signal[]
  credential: Credential
  privateData: PrivateData[]
  /** What no local tool can read. Never present this as "absent". */
  notChecked: string[]
}

export interface Answers {
  /** How AI took part. `minor` is colour, blur, noise or another small touch-up. */
  ai?: 'created' | 'edited' | 'minor' | 'none'
  /** Could someone mistake it for a real photo, video or recording? */
  realistic?: boolean
  /** Does it show a person made by AI? */
  aiPerson?: boolean
}

export type LabelOutlook = 'likely' | 'discreet' | 'possible' | 'unknown' | 'none'
export type Declaration = 'required' | 'recommended' | 'not-required' | 'do-not' | 'ask'
export type Confidence = 'high' | 'medium' | 'low'

export interface DeclarationField {
  api: string | null
  metricool: string | null
  value: boolean
}

export interface NetworkAdvice {
  network: NetworkId
  name: string
  applies: boolean
  label: LabelOutlook
  labelText: string
  declaration: Declaration
  declarationText: string
  where: string
  field: DeclarationField
  confidence: Confidence
  sources: { title: string; url: string }[]
  reviewedAt: string
  /** True when the rule was reviewed too long ago to rely on. */
  stale: boolean
}

export interface Report {
  inspection: Inspection
  answers: Answers
  networks: NetworkAdvice[]
  /** The file and the answers disagree. */
  conflict: { text: string; steps: string[] } | null
  /** Hold for a person to look at before publishing. */
  needsReview: boolean
  summary: string
}

export class CheckError extends Error {
  readonly code: 'unsupported' | 'unreadable' | 'signed' | 'too-large'
  constructor(code: CheckError['code'], message: string) {
    super(message)
    this.name = 'CheckError'
    this.code = code
  }
}
