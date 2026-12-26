import { RULES } from './rules.ts'

const parameter = (name: string, description: string, schema: object) => ({
  name,
  in: 'query',
  required: false,
  description,
  schema,
})

const problem = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
})

const file = {
  required: true,
  content: {
    'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
    'multipart/form-data': {
      schema: {
        type: 'object',
        required: ['file'],
        properties: {
          file: { type: 'string', format: 'binary' },
          ai: { type: 'string', enum: ['created', 'edited', 'minor', 'none'] },
          realistic: { type: 'string', enum: ['true', 'false'] },
          aiPerson: { type: 'string', enum: ['true', 'false'] },
          networks: { type: 'string' },
        },
      },
    },
  },
}

export function openapi(server: string, version: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Oryns CleanPost',
      version,
      description:
        'Confere os sinais de IA de um arquivo e diz o que declarar em cada rede. Não guarda arquivos e não esconde o uso de IA.',
      license: { name: 'MIT', identifier: 'MIT' },
    },
    servers: [{ url: server }],
    paths: {
      '/v1/check': {
        post: {
          operationId: 'check',
          summary: 'Confere um arquivo',
          parameters: [
            parameter('ai', 'Como a IA participou.', {
              type: 'string',
              enum: ['created', 'edited', 'minor', 'none'],
            }),
            parameter('realistic', 'Dá para confundir com algo real?', { type: 'boolean' }),
            parameter('aiPerson', 'Mostra uma pessoa feita por IA?', { type: 'boolean' }),
            parameter(
              'networks',
              `Redes, separadas por vírgula: ${RULES.map(({ id }) => id).join(', ')}.`,
              {
                type: 'string',
              },
            ),
          ],
          requestBody: file,
          responses: {
            200: {
              description: 'O relatório',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Report' } } },
            },
            400: problem('Pedido inválido'),
            413: problem('Arquivo grande demais'),
            415: problem('Formato não aceito'),
            422: problem('Arquivo corrompido'),
          },
        },
      },
      '/v1/clean': {
        post: {
          operationId: 'clean',
          summary: 'Tira dados privados e mantém a informação sobre IA',
          requestBody: file,
          responses: {
            200: {
              description: 'O arquivo limpo',
              content: {
                'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
              },
            },
            409: problem('O arquivo tem credencial C2PA e não pode ser alterado'),
            415: problem('Formato não aceito'),
          },
        },
      },
      '/v1/rules': {
        get: {
          operationId: 'rules',
          summary: 'As regras de cada rede, com fonte e data',
          responses: { 200: { description: 'As regras' } },
        },
      },
      '/v1/health': {
        get: {
          operationId: 'health',
          summary: 'Diz se o serviço está no ar',
          responses: { 200: { description: 'No ar' } },
        },
      },
    },
    components: {
      schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: { code: { type: 'string' }, message: { type: 'string' } },
            },
          },
        },
        Report: {
          type: 'object',
          required: ['inspection', 'answers', 'networks', 'conflict', 'needsReview', 'summary'],
          properties: {
            summary: { type: 'string' },
            needsReview: { type: 'boolean' },
            inspection: {
              type: 'object',
              properties: {
                format: { type: 'string' },
                level: { type: 'string', enum: ['created', 'composite', 'edited', 'none'] },
                signals: { type: 'array', items: { type: 'object' } },
                credential: { type: 'object' },
                privateData: { type: 'array', items: { type: 'object' } },
                notChecked: { type: 'array', items: { type: 'string' } },
              },
            },
            answers: { type: 'object' },
            conflict: { type: ['object', 'null'] },
            networks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  network: { type: 'string', enum: RULES.map(({ id }) => id) },
                  name: { type: 'string' },
                  label: {
                    type: 'string',
                    enum: ['likely', 'discreet', 'possible', 'unknown', 'none'],
                  },
                  declaration: {
                    type: 'string',
                    enum: ['required', 'recommended', 'not-required', 'do-not', 'ask'],
                  },
                  field: {
                    type: 'object',
                    properties: {
                      api: { type: ['string', 'null'] },
                      metricool: { type: ['string', 'null'] },
                      value: { type: 'boolean' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  }
}
