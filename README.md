# Oryns CleanPost

**Saiba antes de publicar se o post vai ganhar o rótulo de IA.**

[Abrir a página](https://marden-melo.github.io/oryns-cleanpost/) · [In English](README.en.md)

![Um post de exemplo com o rótulo "Conteúdo de IA"](assets/capa.png)

Muitos programas gravam no arquivo que usaram IA, às vezes por um retoque pequeno. O Instagram e outras redes leem essa marca e põem o rótulo sozinhos. O CleanPost lê o arquivo antes de você publicar e mostra:

- quais sinais de IA existem e que programa gravou;
- o que declarar no Instagram, Facebook, Threads, TikTok, YouTube, LinkedIn, Pinterest e X, com a fonte de cada regra;
- como corrigir na origem quando a marca está errada;
- que dados privados estão no arquivo, como local, aparelho e autor, e como tirar.

Aceita JPG, PNG, WebP, HEIC, AVIF, MP4 e MOV. A página, o app e o comando leem tudo no seu computador.

> **Ele não esconde o uso de IA.** Limpar tira dados privados e mantém o que o arquivo diz sobre IA. Arquivo com credencial C2PA não é alterado.

## No Mac

Baixe o [app da barra de menu](https://github.com/marden-melo/oryns-cleanpost/releases/latest/download/Oryns-CleanPost-mac.zip), descompacte e mova para Aplicativos. Depois, solte uma foto ou um vídeo no ícone. Funciona sem internet, no macOS 13.3 ou mais novo.

O app ainda não tem a verificação da Apple, então o Mac bloqueia a primeira abertura. Para liberar, tente abrir uma vez e vá em Ajustes do Sistema, Privacidade e Segurança, **Abrir Mesmo Assim**.

Para ter **Conferir rótulo de IA** no botão direito do Finder, instale o comando abaixo e rode:

```bash
cleanpost finder
```

## No terminal

Você precisa do [Node.js](https://nodejs.org) 22.18 ou mais novo:

```bash
npm install -g https://github.com/marden-melo/oryns-cleanpost/releases/latest/download/oryns-cleanpost.tgz
```

```bash
cleanpost foto.jpg
```

| Comando                                       | O que faz                                  |
| --------------------------------------------- | ------------------------------------------ |
| `cleanpost pasta/ --ia nao`                   | Confere tudo na pasta, sem perguntar       |
| `cleanpost foto.jpg --ia editou --real sim`   | Responde às perguntas pela linha           |
| `cleanpost foto.jpg --redes instagram,tiktok` | Mostra só essas redes                      |
| `cleanpost foto.jpg --html relatorio.html`    | Salva um relatório para abrir no navegador |
| `cleanpost foto.jpg --json`                   | Devolve tudo em JSON                       |
| `cleanpost limpar foto.jpg`                   | Salva uma cópia sem os dados privados      |
| `cleanpost regras`                            | Lista as regras, com fonte e data          |

Sai com `0` se está tudo certo, `1` se alguém precisa olhar e `2` se algo falhou. Sem `--ia`, falta uma resposta, então sai com `1`.

## API

```bash
cleanpost servir
```

```bash
curl --data-binary @foto.jpg 'http://localhost:4170/v1/check?ai=created&realistic=true&networks=instagram'
```

| Endereço            | O que faz                            |
| ------------------- | ------------------------------------ |
| `POST /v1/check`    | Confere o arquivo                    |
| `POST /v1/clean`    | Devolve o arquivo sem dados privados |
| `GET /v1/rules`     | Regras das redes                     |
| `GET /openapi.json` | Descrição completa da API            |

Para usar em outro computador, rode com Docker e exija uma chave. Ela vai no cabeçalho `Authorization: Bearer`:

```bash
docker run -p 4170:4170 -e CLEANPOST_CHAVE=troque-esta-chave ghcr.io/marden-melo/oryns-cleanpost
```

A API não guarda arquivos. O limite é de 100 MB por arquivo.

## n8n e Make

Os dois precisam da API acima no ar.

**n8n.** No seu servidor, instale o nó na pasta de nós e reinicie o n8n:

```bash
mkdir -p ~/.n8n/nodes && npm install --prefix ~/.n8n/nodes https://github.com/marden-melo/oryns-cleanpost/releases/latest/download/n8n-nodes-oryns-cleanpost.tgz
```

O nó **Oryns CleanPost** recebe o arquivo e devolve a resposta de cada rede. Para preencher o campo de IA do Instagram, use `{{ $json.networks.instagram.value }}`. O n8n Cloud só aceita nós verificados, e este ainda não é.

**Make.** Baixe a [definição do app](https://github.com/marden-melo/oryns-cleanpost/releases/latest/download/make.zip) e publique na sua conta com a [extensão do Make para o VS Code](https://developers.make.com/custom-apps-documentation/get-started/choose-how-to-build-your-custom-app/apps-sdk). O Make só alcança uma API com endereço na internet. O passo a passo está em [integrations/make](integrations/make).

## Como biblioteca

```js
import { check } from 'oryns-cleanpost'
import { readFile } from 'node:fs/promises'

const report = await check(await readFile('foto.jpg'), { ai: 'edited', realistic: true })
console.log(report.summary)
```

## O que ele não consegue ver

- **Marcas invisíveis**, como o SynthID do Google. Só o dono da marca consegue ler.
- **A detecção própria de cada rede**, que olha a imagem e não o arquivo.

Por isso, quando não acha nada, ele diz "nenhum sinal", e não que a imagem é real. As regras mudam: cada uma mostra a data da revisão e é marcada como vencida depois de 4 meses.

## Licença

[MIT](LICENSE). Projeto independente, sem ligação com as redes citadas. Não é orientação jurídica.
