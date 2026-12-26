import type { Inspection, PrivateData } from 'oryns-cleanpost'
import type { Job } from './worker.ts'

export interface Cleaned {
  bytes: Uint8Array<ArrayBuffer>
  removed: PrivateData[]
  notes: string[]
  after: Inspection
}

type Waiting = { resolve: (value: never) => void; reject: (error: Error) => void }

const waiting = new Map<number, Waiting>()
let worker: Worker | undefined
let next = 0

function start(): Worker {
  const created = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  created.onmessage = ({ data }) => {
    const job = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.error) job?.reject(new Error(data.error.message))
    else job?.resolve(data.result as never)
  }
  created.onerror = () => {
    for (const job of waiting.values()) {
      job.reject(new Error('O leitor não carregou. Confira sua conexão e recarregue a página.'))
    }
    waiting.clear()
    created.terminate()
    worker = undefined
  }
  return created
}

function send<T>(kind: Job['kind'], file?: File): Promise<T> {
  worker ??= start()
  const id = ++next
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as Waiting['resolve'], reject })
    worker!.postMessage({ id, kind, file } satisfies Job)
  })
}

export const inspectFile = (file: File) => send<Inspection>('inspect', file)
export const cleanFile = (file: File) => send<Cleaned>('clean', file)
/** Gets the reader ready while the person is still choosing a file. */
export const warmUp = () => void send('warm').catch(() => {})
