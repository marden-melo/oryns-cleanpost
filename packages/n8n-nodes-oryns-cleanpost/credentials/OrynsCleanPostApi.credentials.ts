import type {
  IAuthenticateGeneric,
  Icon,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from 'n8n-workflow'

export class OrynsCleanPostApi implements ICredentialType {
  name = 'orynsCleanPostApi'

  displayName = 'Oryns CleanPost API'

  icon: Icon = {
    light: 'file:../nodes/OrynsCleanPost/cleanpost.svg',
    dark: 'file:../nodes/OrynsCleanPost/cleanpost.dark.svg',
  }

  documentationUrl = 'https://github.com/marden-melo/oryns-cleanpost#n8n-e-make'

  properties: INodeProperties[] = [
    {
      displayName: 'Server Address',
      name: 'baseUrl',
      type: 'string',
      default: 'http://localhost:4170',
      placeholder: 'https://cleanpost.example.com',
      description: 'Where the CleanPost API runs, without /v1 at the end',
      required: true,
    },
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      description: 'Leave empty when your own server does not ask for a key',
    },
  ]

  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: {
        Authorization: '={{$credentials.apiKey ? "Bearer " + $credentials.apiKey : ""}}',
      },
    },
  }

  test: ICredentialTestRequest = {
    request: {
      baseURL: '={{$credentials.baseUrl.replace(new RegExp("/+$"), "")}}',
      url: '/v1/rules',
    },
  }
}
