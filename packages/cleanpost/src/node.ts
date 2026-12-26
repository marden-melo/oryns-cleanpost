import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { setEngineSource } from './credential.ts'

setEngineSource(() =>
  readFile(createRequire(import.meta.url).resolve('@contentauth/c2pa-wasm/c2pa.wasm')),
)

export * from './index.ts'
