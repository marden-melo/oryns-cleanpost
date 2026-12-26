import type { Confidence, NetworkId, SignalLevel } from './types.ts'

type Read = 'yes' | 'no' | 'partly' | 'unknown'

export interface NetworkRule {
  id: NetworkId
  name: string
  /** When a person last compared this rule with its sources. */
  reviewedAt: string
  video: boolean
  image: boolean
  reads: { c2pa: Read; iptc: Read }
  /** What the network shows for each kind of signal it reads. */
  shows: Record<Exclude<SignalLevel, 'hint'>, 'likely' | 'discreet' | 'possible'>
  policy: 'required' | 'recommended'
  /** The network's terms forbid declaring AI on content made without it. */
  falseClaimBanned: boolean
  api: string | null
  metricool: string | null
  where: string
  dispute: string
  reach: string | null
  confidence: Confidence
  notes: string[]
  sources: { title: string; url: string }[]
}

const META_SOURCES = [
  {
    title: 'Meta: identificação e rotulagem de conteúdo de IA',
    url: 'https://www.meta.com/help/artificial-intelligence/1783222608822690/',
  },
  {
    title: 'Instagram: nova abordagem para rótulos de IA (02/12/2026)',
    url: 'https://creators.instagram.com/blog/evolving-our-approach-to-labeling-ai-generated-content',
  },
]

const META_SHOWS = { created: 'likely', edited: 'discreet', composite: 'possible' } as const

export const RULES: NetworkRule[] = [
  {
    id: 'instagram',
    name: 'Instagram',
    reviewedAt: '2026-12-26',
    video: true,
    image: true,
    reads: { c2pa: 'yes', iptc: 'yes' },
    shows: META_SHOWS,
    policy: 'required',
    falseClaimBanned: false,
    api: 'is_ai_generated',
    metricool: 'instagramData.isAiGenerated',
    where: 'No app, ligue o rótulo de IA nas opções avançadas, antes de compartilhar.',
    dispute: 'No status do perfil, escolha “Solicitar uma análise”.',
    reach:
      'O Instagram diz que o rótulo não reduz o alcance. Conteúdo realista de IA sem rótulo, quando detectado, sai das recomendações.',
    confidence: 'high',
    notes: ['No carrossel, a declaração vale para o post inteiro.'],
    sources: [
      ...META_SOURCES,
      {
        title: 'API do Instagram: is_ai_generated (22/06/2026)',
        url: 'https://developers.facebook.com/docs/instagram-platform/changelog/',
      },
    ],
  },
  {
    id: 'facebook',
    name: 'Facebook',
    reviewedAt: '2026-12-26',
    video: true,
    image: true,
    reads: { c2pa: 'yes', iptc: 'yes' },
    shows: META_SHOWS,
    policy: 'required',
    falseClaimBanned: false,
    api: 'is_ai_generated (só em Reels)',
    metricool: null,
    where: 'No app, ligue o rótulo de IA ao criar o post ou o reel.',
    dispute: 'Peça uma análise pela notificação ou pelo status do perfil.',
    reach: 'A Meta diz que conteúdo realista de IA sem rótulo pode sair das recomendações.',
    confidence: 'medium',
    notes: ['Não encontramos campo de IA na API para posts, fotos e vídeos comuns.'],
    sources: [
      ...META_SOURCES,
      {
        title: 'API de Reels do Facebook',
        url: 'https://developers.facebook.com/documentation/video-api/guides/reels-publishing',
      },
    ],
  },
  {
    id: 'threads',
    name: 'Threads',
    reviewedAt: '2026-12-26',
    video: true,
    image: true,
    reads: { c2pa: 'yes', iptc: 'yes' },
    shows: META_SHOWS,
    policy: 'required',
    falseClaimBanned: false,
    api: 'is_made_with_ai',
    metricool: 'threadsData.isAiGenerated',
    where: 'No app, ligue o rótulo de IA nas opções do post.',
    dispute: 'Peça uma análise pela notificação ou pelo status do perfil.',
    reach: null,
    confidence: 'high',
    notes: ['Mandar “false” pela API não impede o rótulo automático.'],
    sources: [
      ...META_SOURCES,
      {
        title: 'API do Threads: is_made_with_ai (09/12/2026)',
        url: 'https://developers.facebook.com/documentation/threads/reference/publishing',
      },
    ],
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    reviewedAt: '2026-12-26',
    video: true,
    image: true,
    reads: { c2pa: 'yes', iptc: 'unknown' },
    shows: { created: 'likely', edited: 'possible', composite: 'possible' },
    policy: 'required',
    falseClaimBanned: true,
    api: 'is_aigc',
    metricool: 'tiktokData.isAigc',
    where: 'Em “Mais opções”, ligue “Conteúdo gerado por IA”, antes de publicar.',
    dispute: 'O rótulo automático não pode ser removido por quem publicou.',
    reach: 'O TikTok diz que ligar essa opção não afeta a distribuição.',
    confidence: 'high',
    notes: [],
    sources: [
      {
        title: 'TikTok: conteúdo gerado por IA',
        url: 'https://www.tiktok.com/support/faq_detail?id=7636670084747893268',
      },
      {
        title: 'API do TikTok: is_aigc (22/12/2026)',
        url: 'https://developers.tiktok.com/doc/content-posting-api-reference-direct-post',
      },
    ],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    reviewedAt: '2026-12-26',
    video: true,
    image: false,
    reads: { c2pa: 'yes', iptc: 'unknown' },
    shows: { created: 'likely', edited: 'possible', composite: 'possible' },
    policy: 'required',
    falseClaimBanned: false,
    api: 'status.containsSyntheticMedia',
    metricool: 'youtubeData.isAiGeneratedContent',
    where: 'No Studio, em “Conteúdo alterado”, responda “Sim”.',
    dispute:
      'Mude a resposta no Studio. Não dá para mudar quando o rótulo veio do C2PA, das ferramentas do YouTube ou de revisão manual.',
    reach: 'O YouTube diz que o rótulo, sozinho, não afeta alcance nem monetização.',
    confidence: 'high',
    notes: ['Roteiro, legenda, título e miniatura feitos com IA não precisam de declaração.'],
    sources: [
      {
        title: 'YouTube: divulgar conteúdo alterado ou sintético',
        url: 'https://support.google.com/youtube/answer/14328491',
      },
      {
        title: 'API do YouTube: containsSyntheticMedia (03/12/2026)',
        url: 'https://developers.google.com/youtube/v3/docs/videos',
      },
    ],
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    reviewedAt: '2026-12-26',
    video: true,
    image: true,
    reads: { c2pa: 'yes', iptc: 'no' },
    shows: { created: 'likely', edited: 'likely', composite: 'likely' },
    policy: 'recommended',
    falseClaimBanned: false,
    api: null,
    metricool: null,
    where: 'O LinkedIn não tem botão de IA. Se quiser avisar, escreva no texto do post.',
    dispute: 'Não encontramos um caminho oficial para contestar.',
    reach: null,
    confidence: 'medium',
    notes: [
      'Mídia que distorce pessoas ou fatos reais precisa de aviso.',
      'O ícone aparece em arquivos com credencial C2PA e mostra se a IA criou ou editou.',
    ],
    sources: [
      {
        title: 'LinkedIn: credenciais de conteúdo',
        url: 'https://www.linkedin.com/help/linkedin/answer/a6282984',
      },
      {
        title: 'IPTC: teste de março de 2026 nas redes',
        url: 'https://iptc.org/news/ai-disclosure-on-social-media-a-work-in-progress/',
      },
    ],
  },
  {
    id: 'pinterest',
    name: 'Pinterest',
    reviewedAt: '2026-12-26',
    video: true,
    image: true,
    reads: { c2pa: 'partly', iptc: 'yes' },
    shows: { created: 'likely', edited: 'likely', composite: 'likely' },
    policy: 'recommended',
    falseClaimBanned: false,
    api: 'ai_disclosures: AI_MODIFIED',
    metricool: 'pinterestData.isAiGenerated',
    where: 'Ao criar o Pin, marque que ele tem conteúdo modificado por IA.',
    dispute: 'Envie um recurso pelo formulário de suporte do Pinterest.',
    reach: null,
    confidence: 'medium',
    notes: [
      'O Pinterest também usa detecção própria, que não depende do arquivo.',
      'Não encontramos regra que obrigue a declarar em Pins comuns.',
    ],
    sources: [
      {
        title: 'Pinterest: rótulos de IA',
        url: 'https://help.pinterest.com/en/article/gen-ai-labels',
      },
      {
        title: 'API do Pinterest: ai_disclosures',
        url: 'https://github.com/pinterest/api-description',
      },
    ],
  },
  {
    id: 'x',
    name: 'X',
    reviewedAt: '2026-12-26',
    video: true,
    image: true,
    reads: { c2pa: 'unknown', iptc: 'unknown' },
    shows: { created: 'possible', edited: 'possible', composite: 'possible' },
    policy: 'recommended',
    falseClaimBanned: false,
    api: 'made_with_ai',
    metricool: null,
    where: 'Ao postar, ligue “Made with AI” no menu da mídia.',
    dispute: 'Não encontramos um caminho oficial para contestar.',
    reach: null,
    confidence: 'low',
    notes: [
      'Quem monetiza precisa declarar vídeo de guerra feito por IA.',
      'Há relato de foto com retoque do Photoshop rotulada no X.',
    ],
    sources: [
      {
        title: 'API do X: made_with_ai',
        url: 'https://docs.x.com/x-api/posts/create-post',
      },
    ],
  },
]

/** After this many days a rule is shown as out of date. */
export const RULE_LIFETIME_DAYS = 120
