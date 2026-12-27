import type { Report } from 'oryns-cleanpost'

/** Whether a question that changes the answer is still open. */
export const isOpen = ({ networks }: Report) =>
  networks.some(({ declaration }) => declaration === 'ask')

/** The networks where the file has to be declared. */
export const toDeclare = ({ networks }: Report) =>
  networks
    .filter(({ applies, declaration }) => applies && declaration === 'required')
    .map(({ name }) => name)

/** One file of the list, in a few words. */
export function batchState(report: Report): string {
  if (isOpen(report)) return 'falta responder'
  const names = toDeclare(report)
  return names.length ? `declare em ${names.join(', ')}` : 'não precisa declarar'
}
