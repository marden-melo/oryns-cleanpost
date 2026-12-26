// Brings the official C2PA trust list into the package, so checking needs no network.
import { writeFile } from 'node:fs/promises'

const url =
  'https://raw.githubusercontent.com/c2pa-org/conformance-public/main/trust-list/C2PA-TRUST-LIST.pem'
const response = await fetch(url, { signal: AbortSignal.timeout(20_000) })
if (!response.ok) throw new Error(`HTTP ${response.status}`)
const certificates = (await response.text()).match(
  /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g,
)
if (!certificates || certificates.length < 5) throw new Error('the list looks wrong')
const day = new Date().toISOString().slice(0, 10)
await writeFile(
  new URL('../src/trust.ts', import.meta.url),
  `// Made by scripts/update-trust.mjs. Do not edit.
// Source: ${url}

export const TRUST_LIST_DATE = '${day}'

export const TRUST_LIST = \`${certificates.join('\n').replace(/\r/g, '')}\n\`
`,
)
console.log(`${certificates.length} certificates, ${day}`)
