import { RULE_LIFETIME_DAYS, RULES, type NetworkRule } from './rules.ts'
import type {
  Answers,
  Declaration,
  Inspection,
  LabelOutlook,
  NetworkAdvice,
  NetworkId,
  Report,
  Signal,
} from './types.ts'

const OUTLOOK_RANK: Record<LabelOutlook, number> = {
  none: 0,
  unknown: 1,
  possible: 2,
  discreet: 3,
  likely: 4,
}

function outlook(rule: NetworkRule, signals: Signal[]): LabelOutlook {
  let best: LabelOutlook = 'none'
  for (const signal of signals) {
    let now: LabelOutlook = 'none'
    if (signal.level === 'hint') now = 'unknown'
    else {
      const read = signal.channel === 'c2pa' ? rule.reads.c2pa : rule.reads.iptc
      if (read === 'yes') now = rule.shows[signal.level]
      else if (read === 'partly') now = 'possible'
      else if (read === 'unknown') now = 'unknown'
    }
    if (OUTLOOK_RANK[now] > OUTLOOK_RANK[best]) best = now
  }
  return best
}

const LABEL_TEXT: Record<LabelOutlook, string> = {
  likely: 'Há um sinal que a rede lê. O rótulo automático é provável.',
  discreet: 'O sinal é de edição. A informação deve ficar só em “Opções”, fora do post.',
  possible: 'Há um sinal que pode gerar rótulo. A rede não explica em que casos.',
  unknown: 'Há um sinal, mas a rede não diz se lê esse tipo.',
  none: 'Nenhum sinal que esta rede diga ler. Ela ainda pode usar detecção própria.',
}

function declaration(rule: NetworkRule, answers: Answers): [Declaration, string] {
  const { ai, realistic } = answers
  if (ai === undefined)
    return ['ask', 'Responda como a IA foi usada para saber se precisa declarar.']
  if (ai === 'none' || ai === 'minor') {
    if (rule.falseClaimBanned) {
      return [
        'do-not',
        `Não declare. Os termos do ${rule.name} proíbem marcar como IA o que não é.`,
      ]
    }
    return [
      'not-required',
      ai === 'none' ? 'Não há IA para declarar.' : 'Retoque pequeno não precisa de declaração.',
    ]
  }
  if (realistic === undefined) return ['ask', 'Responda se o conteúdo parece real.']
  if (!realistic) {
    return ['not-required', 'Desenho, pintura e animação evidentes não precisam de declaração.']
  }
  return rule.policy === 'required'
    ? ['required', 'Declare. A rede exige aviso em conteúdo realista criado ou alterado com IA.']
    : ['recommended', 'Declare por precaução. Não encontramos exigência geral nesta rede.']
}

function isStale(reviewedAt: string, now: Date): boolean {
  return now.getTime() - Date.parse(reviewedAt) > RULE_LIFETIME_DAYS * 86_400_000
}

function adviseNetwork(
  rule: NetworkRule,
  inspection: Inspection,
  answers: Answers,
  now: Date,
): NetworkAdvice {
  const isVideo = inspection.format === 'mp4' || inspection.format === 'mov'
  const applies = isVideo ? rule.video : rule.image
  const label = applies ? outlook(rule, inspection.signals) : 'none'
  const [kind, text]: [Declaration, string] = applies
    ? declaration(rule, answers)
    : [
        'not-required',
        'Esta rede recebe vídeo. Imagem usada como miniatura não precisa de declaração.',
      ]
  const value = kind === 'required' || kind === 'recommended'
  const person = rule.id === 'pinterest' && value && answers.aiPerson
  return {
    network: rule.id,
    name: rule.name,
    applies,
    label,
    labelText: applies ? LABEL_TEXT[label] : 'Não se aplica a imagens.',
    declaration: kind,
    declarationText: text,
    where: rule.where,
    field: {
      api: person ? 'ai_disclosures: AI_MODIFIED, SYNTHETIC_PERFORMER' : rule.api,
      metricool: person ? 'pinterestData.isAiGeneratedPerson' : rule.metricool,
      value,
    },
    confidence: rule.confidence,
    sources: rule.sources,
    reviewedAt: rule.reviewedAt,
    stale: isStale(rule.reviewedAt, now),
  }
}

/** How to fix a wrong signal where it was born. None of these hides real use of AI. */
const FIXES: [RegExp, string[]][] = [
  [
    /photoshop|lightroom|camera raw/i,
    [
      'Volte ao arquivo original, antes do retoque.',
      'No Photoshop, desligue “Use Generative AI” na ferramenta Remover e refaça o retoque. Para poeira e manchas, a versão comum costuma bastar.',
      'Exporte de novo e confira o novo arquivo aqui.',
    ],
  ],
  [
    /canva/i,
    [
      'No Canva, procure no design elementos marcados como IA ou edições do Estúdio Mágico.',
      'Troque esses elementos por outros sem IA, ou pela sua foto original.',
      'Baixe de novo e confira o novo arquivo aqui.',
    ],
  ],
  [
    /express|firefly|adobe/i,
    [
      'Procure elementos da Adobe feitos com IA, como ícones, flores e fundos prontos.',
      'Troque por elementos sem IA e exporte de novo.',
      'Confira o novo arquivo aqui.',
    ],
  ],
  [
    /apple|iphone|photos|clean up/i,
    [
      'No app Fotos, use “Reverter” para voltar à foto original.',
      'Refaça só os ajustes comuns, como luz, cor e corte, sem o Clean Up.',
      'Exporte de novo e confira aqui.',
    ],
  ],
]

const GENERIC_FIX = [
  'Descubra em que passo a marca entrou: confira aqui o arquivo original e cada versão salva.',
  'Refaça esse passo sem o recurso de IA, a partir do original.',
  'Exporte de novo e confira o novo arquivo.',
]

function findConflict(inspection: Inspection, answers: Answers): Report['conflict'] {
  const { level, signals } = inspection
  const main = signals.find((signal) => signal.level !== 'hint')
  if (level === 'none' || !main || answers.ai === undefined) return null
  const by = main.tool ? ` por ${main.tool}` : ''
  if (answers.ai === 'none' || (answers.ai === 'minor' && level === 'created')) {
    return {
      text:
        answers.ai === 'none'
          ? `Você disse que não usou IA, mas o arquivo traz uma marca gravada${by}.`
          : `Você disse que foi só um retoque, mas o arquivo diz que a imagem inteira foi criada por IA. A marca foi gravada${by}.`,
      steps: [
        ...(FIXES.find(([tool]) => tool.test(main.tool ?? ''))?.[1] ?? GENERIC_FIX),
        'Se o rótulo errado aparecer mesmo assim, guarde o original e peça uma análise à rede.',
      ],
    }
  }
  if (answers.ai === 'edited' && level === 'created') {
    return {
      text: `Você disse que a IA só editou, mas o arquivo diz que ela criou tudo. A marca foi gravada${by}.`,
      steps: [
        'Se a base é uma foto sua, exporte de novo a partir do projeto que contém a foto original.',
        'Se a base também saiu de um gerador, a resposta certa é “criou”.',
      ],
    }
  }
  return null
}

function summarize(inspection: Inspection, networks: NetworkAdvice[]): string {
  const file = {
    created: 'O arquivo diz que foi criado por IA.',
    composite: 'O arquivo diz que tem uma parte feita por IA.',
    edited: 'O arquivo diz que foi editado com IA.',
    none: inspection.signals.length
      ? 'O arquivo não declara IA, mas traz pistas de um gerador.'
      : 'Nenhum sinal de IA no arquivo.',
  }[inspection.level]
  const names = (kind: Declaration) =>
    networks.filter((item) => item.declaration === kind).map((item) => item.name)
  const required = names('required')
  const list = new Intl.ListFormat('pt-BR').format(required)
  return required.length ? `${file} Declare em: ${list}.` : file
}

export interface AdviseOptions {
  networks?: NetworkId[]
  now?: Date
}

export function advise(
  inspection: Inspection,
  answers: Answers = {},
  options: AdviseOptions = {},
): Report {
  const now = options.now ?? new Date()
  const networks = RULES.filter(
    (rule) => !options.networks?.length || options.networks.includes(rule.id),
  ).map((rule) => adviseNetwork(rule, inspection, answers, now))
  const conflict = findConflict(inspection, answers)
  const hintOnly = inspection.level === 'none' && inspection.signals.length > 0
  return {
    inspection,
    answers,
    networks,
    conflict,
    needsReview:
      conflict !== null ||
      networks.some((item) => item.declaration === 'ask') ||
      inspection.credential.state === 'invalid' ||
      (hintOnly && (answers.ai === 'none' || answers.ai === 'minor')),
    summary: summarize(inspection, networks),
  }
}
