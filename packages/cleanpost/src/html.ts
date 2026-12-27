import type { Credential, Declaration, LabelOutlook, Report } from './types.ts'

export const LABEL: Record<LabelOutlook, string> = {
  likely: 'provável',
  discreet: 'só em Opções',
  possible: 'possível',
  unknown: 'incerto',
  none: 'sem sinal',
}

export const DECLARE: Record<Declaration, string> = {
  required: 'DECLARE',
  recommended: 'recomendado',
  'not-required': 'não precisa',
  'do-not': 'não declare',
  ask: 'falta responder',
}

export const CREDENTIAL: Record<Credential['state'], string> = {
  none: 'sem credencial C2PA',
  trusted: 'credencial C2PA íntegra, de emissor reconhecido',
  valid: 'credencial C2PA íntegra, de emissor fora da lista oficial',
  invalid: 'credencial C2PA quebrada',
  remote: 'a credencial C2PA fica num servidor, e não foi consultada',
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** One page with no scripts and no outside files. Everything from the media is escaped. */
export function htmlReport(
  items: ({ name: string } & ({ report: Report } | { error: string }))[],
): string {
  const sections = items.map((item) => {
    const { name } = item
    if ('error' in item) {
      return `<article><h2>${escape(name)}</h2><p>${escape(item.error)}</p></article>`
    }
    const { report } = item
    const { inspection, conflict, networks } = report
    const list = (rows: string[]) => `<ul>${rows.map((row) => `<li>${row}</li>`).join('')}</ul>`
    return `<article><h2>${escape(name)}</h2><p class="summary">${escape(report.summary)}</p>
${conflict ? `<section class="conflict"><h3>Arquivo e resposta não combinam</h3><p>${escape(conflict.text)}</p><ol>${conflict.steps.map((step) => `<li>${escape(step)}</li>`).join('')}</ol></section>` : ''}
<h3>O que o arquivo diz</h3>${list([
      ...inspection.signals.map(
        ({ text, tool }) => `${escape(text)}${tool ? ` <small>${escape(tool)}</small>` : ''}`,
      ),
      escape(
        `${CREDENTIAL[inspection.credential.state]}.`.replace(/^./, (letter) =>
          letter.toUpperCase(),
        ),
      ),
    ])}
${inspection.privateData.length ? `<h3>Dados privados</h3>${list(inspection.privateData.map(({ label, detail }) => `${escape(label)}: ${escape(detail)}`))}` : ''}
<h3>Em cada rede</h3><table><thead><tr><th>Rede</th><th>Rótulo</th><th>Declaração</th><th>Onde</th></tr></thead><tbody>${networks
      .map(
        (item) =>
          `<tr><th>${item.name}</th><td>${item.applies ? LABEL[item.label] : 'não se aplica'}</td><td class="${item.declaration}">${DECLARE[item.declaration]}<br><small>${escape(item.declarationText)}</small></td><td>${escape(item.where)}</td></tr>`,
      )
      .join('')}</tbody></table></article>`
  })
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Oryns CleanPost: relatório</title>
<style>:root{color-scheme:light dark;--line:light-dark(#c9d5e2,#2c4261);--warn:light-dark(#9a3412,#ffb547)}body{font:16px/1.5 ui-sans-serif,system-ui,sans-serif;max-width:60rem;margin:3rem auto;padding:0 1.25rem;background:light-dark(#f4f7fa,#0c1626);color:light-dark(#0c1626,#edf2f7)}h2{margin:0;overflow-wrap:anywhere}h3{margin:1.75rem 0 .5rem}article{border-top:2px solid;padding:1.5rem 0 2.5rem}.summary{font-size:1.2rem}.conflict{border:1px solid var(--warn);padding:0 1.25rem}table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:.6rem .75rem .6rem 0;border-top:1px solid var(--line)}.required{color:var(--warn);font-weight:600}small{font-weight:400;opacity:.8}</style>
<h1>Oryns CleanPost</h1>${sections.join('')}<p><small>Não verificado: marcas invisíveis, como SynthID, e a detecção própria das redes.</small></p></html>`
}
