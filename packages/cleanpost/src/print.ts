import { styleText } from 'node:util'
import { CREDENTIAL, DECLARE, LABEL } from './html.ts'
import type { Report } from './types.ts'

export function printReport(name: string, report: Report): string {
  const { inspection, networks, conflict } = report
  const bold = (text: string) => styleText('bold', text)
  const dim = (text: string) => styleText('dim', text)
  const lines = [bold(name), report.summary, '']
  for (const signal of inspection.signals) {
    lines.push(`  • ${signal.text}${signal.tool ? dim(` (${signal.tool})`) : ''}`)
  }
  const { credential } = inspection
  lines.push(
    `  • ${CREDENTIAL[credential.state]}${credential.signer ? dim(` (${credential.signer})`) : ''}`,
  )
  for (const problem of credential.problems) lines.push(`    ${styleText('yellow', problem)}`)
  if (inspection.privateData.length) {
    lines.push('', bold('Dados privados no arquivo'))
    for (const { label, detail } of inspection.privateData) lines.push(`  • ${label}: ${detail}`)
  }
  if (conflict) {
    lines.push(
      '',
      styleText(['yellow', 'bold'], 'Arquivo e resposta não combinam'),
      `  ${conflict.text}`,
    )
    conflict.steps.forEach((step, index) => lines.push(`  ${index + 1}. ${step}`))
  }
  lines.push(
    '',
    dim(`  ${'Rede'.padEnd(11)}${'Rótulo'.padEnd(15)}${'Declaração'.padEnd(17)}Campo na API`),
  )
  for (const item of networks) {
    const text = DECLARE[item.declaration].padEnd(17)
    const declaration = item.declaration === 'required' ? styleText('yellow', text) : text
    lines.push(
      `  ${item.name.padEnd(11)}${(item.applies ? LABEL[item.label] : 'não se aplica').padEnd(15)}${declaration}${item.field.api ?? '-'}${item.stale ? styleText('yellow', '  regra antiga') : ''}`,
    )
  }
  lines.push(
    '',
    dim('  Não verificado: marcas invisíveis, como SynthID, e a detecção própria das redes.'),
  )
  return lines.join('\n')
}
