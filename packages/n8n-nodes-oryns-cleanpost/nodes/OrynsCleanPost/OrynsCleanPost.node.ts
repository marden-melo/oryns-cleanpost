import type {
  IDataObject,
  IExecuteFunctions,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
  JsonObject,
} from 'n8n-workflow'
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow'

interface NetworkAdvice {
  network: string
  declaration: string
  label: string
  field: { api: string | null; value: boolean }
}

const NETWORKS = [
  { name: 'Facebook', value: 'facebook' },
  { name: 'Instagram', value: 'instagram' },
  { name: 'LinkedIn', value: 'linkedin' },
  { name: 'Pinterest', value: 'pinterest' },
  { name: 'Threads', value: 'threads' },
  { name: 'TikTok', value: 'tiktok' },
  { name: 'X', value: 'x' },
  { name: 'YouTube', value: 'youtube' },
]

export class OrynsCleanPost implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Oryns CleanPost',
    name: 'orynsCleanPost',
    icon: { light: 'file:cleanpost.svg', dark: 'file:cleanpost.dark.svg' },
    group: ['transform'],
    version: 1,
    subtitle: '={{$parameter["operation"] === "check" ? "check file" : "remove private data"}}',
    description: 'Check AI signals in a file and learn what to disclose on each social network',
    defaults: { name: 'Oryns CleanPost' },
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    usableAsTool: true,
    credentials: [{ name: 'orynsCleanPostApi', required: true }],
    properties: [
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        options: [
          {
            name: 'Check',
            value: 'check',
            description: 'Read the AI signals and get the disclosure for each network',
            action: 'Check a file',
          },
          {
            name: 'Remove Private Data',
            value: 'clean',
            description:
              'Remove location, device, author and prompt. What the file says about AI stays.',
            action: 'Remove private data from a file',
          },
        ],
        default: 'check',
      },
      {
        displayName: 'Input Binary Field',
        name: 'binaryField',
        type: 'string',
        default: 'data',
        required: true,
        hint: 'The name of the input field that holds the photo or video',
      },
      {
        displayName: 'AI Use',
        name: 'ai',
        type: 'options',
        options: [
          { name: 'AI Created the Content', value: 'created' },
          { name: 'AI Edited an Important Part', value: 'edited' },
          { name: 'No AI', value: 'none' },
          { name: 'Not Sure', value: '', description: 'The result will ask for a review' },
          { name: 'Only a Small Retouch', value: 'minor' },
        ],
        default: '',
        description: 'How AI took part in this content',
        displayOptions: { show: { operation: ['check'] } },
      },
      {
        displayName: 'Looks Real',
        name: 'realistic',
        type: 'boolean',
        default: true,
        description: 'Whether people could take it for a real person, place or event',
        displayOptions: { show: { operation: ['check'], ai: ['created', 'edited'] } },
      },
      {
        displayName: 'Shows a Person Made by AI',
        name: 'aiPerson',
        type: 'boolean',
        default: false,
        description:
          'Whether it shows a person that AI made. Pinterest has its own field for this.',
        displayOptions: { show: { operation: ['check'], ai: ['created', 'edited'] } },
      },
      {
        displayName: 'Networks',
        name: 'networks',
        type: 'multiOptions',
        options: NETWORKS,
        default: [],
        description: 'Leave empty for all networks',
        displayOptions: { show: { operation: ['check'] } },
      },
      {
        displayName: 'Simplify',
        name: 'simplify',
        type: 'boolean',
        default: true,
        description:
          'Whether to return a simplified version of the response instead of the raw data',
        displayOptions: { show: { operation: ['check'] } },
      },
    ],
  }

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData()
    const output: INodeExecutionData[] = []

    for (let index = 0; index < items.length; index++) {
      try {
        const operation = this.getNodeParameter('operation', index) as string
        const field = this.getNodeParameter('binaryField', index) as string
        const binary = this.helpers.assertBinaryData(index, field)
        const body = await this.helpers.getBinaryDataBuffer(index, field)
        const { baseUrl } = await this.getCredentials('orynsCleanPostApi', index)
        const address = String(baseUrl).replace(/\/+$/, '')
        const headers = { 'Content-Type': 'application/octet-stream' }

        if (operation === 'clean') {
          const cleaned = (await this.helpers.httpRequestWithAuthentication.call(
            this,
            'orynsCleanPostApi',
            {
              method: 'POST',
              url: `${address}/v1/clean`,
              body,
              headers,
              encoding: 'arraybuffer',
              returnFullResponse: true,
            },
          )) as { body: ArrayBuffer; headers: Record<string, string> }
          const removed = cleaned.headers['x-cleanpost-removed'] ?? ''
          output.push({
            json: { ...items[index].json, removed: removed.split(',').filter(Boolean) },
            binary: {
              ...items[index].binary,
              [field]: await this.helpers.prepareBinaryData(
                Buffer.from(cleaned.body),
                binary.fileName,
                binary.mimeType,
              ),
            },
            pairedItem: { item: index },
          })
          continue
        }

        const ai = this.getNodeParameter('ai', index) as string
        const networks = this.getNodeParameter('networks', index) as string[]
        const qs: IDataObject = {}
        if (ai) qs.ai = ai
        if (ai === 'created' || ai === 'edited') {
          qs.realistic = String(this.getNodeParameter('realistic', index))
          qs.aiPerson = String(this.getNodeParameter('aiPerson', index))
        }
        if (networks.length) qs.networks = networks.join(',')
        const report = (await this.helpers.httpRequestWithAuthentication.call(
          this,
          'orynsCleanPostApi',
          { method: 'POST', url: `${address}/v1/check`, qs, body, headers },
        )) as IDataObject
        const full = (typeof report === 'string' ? JSON.parse(report) : report) as IDataObject

        output.push({
          json: this.getNodeParameter('simplify', index) ? simplify(full) : full,
          binary: items[index].binary,
          pairedItem: { item: index },
        })
      } catch (error) {
        if (this.continueOnFail()) {
          output.push({
            json: { error: (error as Error).message },
            binary: items[index].binary,
            pairedItem: { item: index },
          })
          continue
        }
        if (error instanceof NodeOperationError) {
          throw new NodeOperationError(this.getNode(), error, { itemIndex: index })
        }
        throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: index })
      }
    }
    return [output]
  }
}

/** One flat entry for each network, ready for an expression such as `$json.networks.instagram.value`. */
function simplify(report: IDataObject): IDataObject {
  const inspection = report.inspection as IDataObject
  const networks: IDataObject = {}
  for (const item of report.networks as unknown as NetworkAdvice[]) {
    networks[item.network] = {
      declaration: item.declaration,
      label: item.label,
      field: item.field.api,
      value: item.field.value,
    }
  }
  return {
    summary: report.summary,
    needsReview: report.needsReview,
    aiInFile: inspection.level,
    credential: (inspection.credential as IDataObject).state,
    privateData: (inspection.privateData as IDataObject[]).map(({ kind }) => kind),
    conflict: (report.conflict as IDataObject | null)?.text ?? null,
    networks,
  }
}
