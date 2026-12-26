import wasmUrl from '@contentauth/c2pa-wasm/c2pa.wasm?url'
import { clean, inspect, loadEngine, CheckError } from 'oryns-cleanpost'

export type Job = { id: number; kind: 'inspect' | 'clean' | 'warm'; file?: File }

const post = (message: unknown, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer)

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  const { id, kind, file } = data
  try {
    await loadEngine(new URL(wasmUrl, import.meta.url))
    if (kind === 'warm') {
      post({ id, result: null })
      return
    }
    const bytes = new Uint8Array(await file!.arrayBuffer())
    if (kind === 'inspect') post({ id, result: await inspect(bytes) })
    else {
      const { bytes: cleaned, removed, notes, after } = await clean(bytes)
      post({ id, result: { bytes: cleaned, removed, notes, after } }, [cleaned.buffer])
    }
  } catch (error) {
    console.error(error)
    post({
      id,
      error:
        error instanceof CheckError
          ? { code: error.code, message: error.message }
          : {
              code: 'internal',
              message: 'Não deu para ler este arquivo. Recarregue a página e tente de novo.',
            },
    })
  }
}
