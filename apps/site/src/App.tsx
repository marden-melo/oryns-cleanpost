import { RULES, TRUST_LIST_DATE, type NetworkRule } from 'oryns-cleanpost'
import { useState } from 'react'
import { Checker } from './Checker.tsx'
import { Check, Mark, Section } from './ui.tsx'

const REPO = 'https://github.com/marden-melo/oryns-cleanpost'

/** The paid panel. The page only mentions it once it has an address. */
const PANEL = import.meta.env.VITE_PANEL_URL as string | undefined

const date = (iso: string) => iso.split('-').reverse().join('/')

const READ: Record<NetworkRule['reads']['c2pa'], string> = {
  yes: 'Lê',
  no: 'Não lê',
  partly: 'Lê em parte',
  unknown: 'Não informa se lê',
}

const CONFIDENCE = {
  high: 'Confirmado em fonte oficial.',
  medium: 'Parte vem de testes de terceiros.',
  low: 'Poucas fontes. Confira antes de confiar.',
}

function Rule({ rule, hidden }: { rule: NetworkRule; hidden: boolean }) {
  return (
    <div className="panel" hidden={hidden}>
      <h3>
        {rule.name}:{' '}
        {rule.policy === 'required'
          ? 'conteúdo realista de IA precisa de aviso.'
          : 'avisar é recomendado.'}
      </h3>
      <div className="columns">
        <div>
          <h4>O que a rede lê</h4>
          <ul className="ticks">
            <li>{READ[rule.reads.c2pa]} a credencial C2PA</li>
            <li>{READ[rule.reads.iptc]} o campo IPTC</li>
            {rule.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="amber">O que você faz</h4>
          <ul className="squares">
            <li>{rule.where}</li>
            <li>{rule.dispute}</li>
            {rule.falseClaimBanned && <li>Não marque como IA o que não usou IA. É proibido.</li>}
          </ul>
        </div>
      </div>
      {rule.reach && <p>{rule.reach}</p>}
      <p className="note">
        Revisado em {date(rule.reviewedAt)}. {CONFIDENCE[rule.confidence]}{' '}
        {rule.sources.map((source, index) => (
          <span key={source.url}>
            {index > 0 && ', '}
            <a href={source.url}>{source.title}</a>
          </span>
        ))}
      </p>
    </div>
  )
}

function Rules() {
  const [current, setCurrent] = useState('instagram')
  return (
    <div className="picker">
      <div className="list" role="group" aria-label="Redes">
        {RULES.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === current}
            onClick={() => setCurrent(id)}
          >
            {name}
            <i />
          </button>
        ))}
      </div>
      {RULES.map((rule) => (
        <Rule key={rule.id} rule={rule} hidden={rule.id !== current} />
      ))}
    </div>
  )
}

const TOOLS = [
  {
    name: 'Finder do Mac',
    text: 'Botão direito no arquivo, Ações Rápidas, Conferir rótulo de IA.',
    link: `${REPO}#no-mac`,
    action: 'Instalar',
  },
  {
    name: 'Barra de menu',
    text: 'Solte o arquivo no ícone e veja o resultado, até sem internet.',
    link: `${REPO}/releases/latest`,
    action: 'Baixar o app',
  },
  {
    name: 'Terminal',
    text: 'Confere pastas inteiras e devolve texto, JSON ou uma página pronta.',
    link: `${REPO}#no-terminal`,
    action: 'Ver comandos',
  },
  {
    name: 'n8n e Make',
    text: 'Confere cada arquivo do fluxo e preenche o campo de IA da rede.',
    link: `${REPO}#n8n-e-make`,
    action: 'Ligar ao fluxo',
  },
  {
    name: 'API',
    text: 'Roda no seu servidor, com a chave que você escolher.',
    link: `${REPO}#api`,
    action: 'Ver a API',
  },
]

const QUESTIONS = [
  {
    q: 'O CleanPost tira o rótulo de IA?',
    a: 'Não. Ele mostra por que o rótulo aparece e ajuda a corrigir quando a marca está errada. Se a IA criou ou mudou a cena, a resposta certa é declarar.',
  },
  {
    q: 'Minha foto é real. Por que o Instagram colocou o rótulo?',
    a: 'Algum recurso de IA passou pelo arquivo, como o preenchimento do Photoshop, um elemento pronto do Canva ou o Clean Up do iPhone. O programa grava isso no arquivo, e o Instagram lê.',
  },
  {
    q: 'Se eu tirar print da imagem, o rótulo some?',
    a: 'A marca do arquivo some, mas as redes também olham a própria imagem. A Meta diz que tira das recomendações o conteúdo realista de IA que ela encontra sem aviso.',
  },
  {
    q: 'O rótulo derruba o alcance?',
    a: 'Instagram, TikTok e YouTube dizem que não. O risco está em não avisar.',
  },
  {
    q: 'O CleanPost descobre se qualquer imagem foi feita por IA?',
    a: 'Não. Ele lê o que está escrito no arquivo. Quando não acha nada, diz isso, e não que a imagem é real. Marcas invisíveis, como o SynthID do Google, só o dono consegue ler.',
  },
]

export function App() {
  const pick = () => window.dispatchEvent(new Event('cleanpost:pick'))
  return (
    <>
      <a className="skip" href="#conteudo">
        Pular para o conteúdo
      </a>
      <header>
        <div className="wrap bar">
          <a href="#conferir" className="brand">
            <Mark />
            <span>
              oryns <b>cleanpost</b>
            </span>
          </a>
          <nav aria-label="Seções">
            <a href="#como">Como funciona</a>
            <a href="#redes">Redes</a>
            <a href="#errado">Rótulo errado</a>
            <a href="#onde">Onde usar</a>
            <a href="#perguntas">Perguntas</a>
          </nav>
          <button type="button" className="button" onClick={pick}>
            Conferir arquivo
          </button>
        </div>
      </header>

      <main id="conteudo">
        <Checker />

        <Section
          id="como"
          number="01"
          name="Como funciona"
          title="Como saber o que declarar."
          tone="light"
        >
          <ol className="steps">
            <li>
              <h3>Solte o arquivo</h3>
              <p>Foto ou vídeo, do jeito que vai para a rede. Pode soltar vários.</p>
            </li>
            <li>
              <h3>Veja o que ele diz</h3>
              <p>A marca de IA, o programa que gravou e os dados privados.</p>
            </li>
            <li>
              <h3>Responda</h3>
              <p>Como a IA participou e se dá para confundir com algo real.</p>
            </li>
            <li>
              <h3>Publique certo</h3>
              <p>O que declarar em cada rede, e onde fica o botão.</p>
            </li>
          </ol>
        </Section>

        <Section
          id="redes"
          number="02"
          name="As redes"
          title="Cada rede lê uma coisa e pede outra."
          lead="Cada regra traz a fonte e a data em que foi conferida. Depois de quatro meses sem revisão, ela aparece como vencida."
        >
          <Rules />
        </Section>

        <Section
          id="errado"
          number="03"
          name="Rótulo errado"
          title="Sua foto é real e ganhou o rótulo?"
          lead="Acontece quando um recurso de IA passou pelo arquivo, mesmo num retoque pequeno ou num enfeite pronto. A correção é na origem."
          tone="deep"
          split
        >
          <ol className="card stair">
            <li>
              <h3>Ache quem gravou</h3>
              <p>Confira a foto original e cada versão salva. A primeira com sinal entrega.</p>
            </li>
            <li>
              <h3>Refaça sem IA</h3>
              <p>
                No Photoshop, desligue a IA da ferramenta Remover. No Canva, troque o elemento. No
                iPhone, reverta o Clean Up.
              </p>
            </li>
            <li>
              <h3>Exporte e confira</h3>
              <p>O arquivo novo precisa sair sem o sinal.</p>
            </li>
            <li>
              <h3>Ainda rotulou? Conteste</h3>
              <p>Guarde o original e peça uma análise à rede.</p>
            </li>
          </ol>
        </Section>

        <Section
          id="onde"
          number="04"
          name="Onde usar"
          title="Use na página, no Mac ou no seu fluxo."
          tone="light"
        >
          <dl className="shelf">
            {TOOLS.map(({ name, text, link, action }) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{text}</dd>
                <dd>
                  <a className="textlink" href={link}>
                    {action}
                  </a>
                </dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section
          id="privacidade"
          number="05"
          name="Privacidade"
          title="Seu arquivo fica com você."
          lead="A leitura acontece dentro do navegador. Uma regra de segurança da própria página impede o envio de dados a outros servidores."
        >
          <ul className="proofs">
            {[
              'O arquivo não é enviado nem guardado',
              'Sem cookies e sem medir visitas',
              'Código aberto, para qualquer um conferir',
              'Limpar nunca apaga a informação sobre IA',
              'Arquivo assinado não é alterado',
              `Lista oficial da C2PA de ${date(TRUST_LIST_DATE)}`,
            ].map((text) => (
              <li key={text}>
                <Check /> {text}
              </li>
            ))}
          </ul>
        </Section>

        <Section
          id="perguntas"
          number="06"
          name="Perguntas"
          title="Dúvidas sobre o rótulo de IA."
          split
        >
          <div className="faq">
            {QUESTIONS.map(({ q, a }) => (
              <details key={q} name="perguntas">
                <summary>
                  {q}
                  <i />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </Section>

        {PANEL && (
          <section className="closing" id="agencias">
            <div>
              <h2>Cuida de vários clientes?</h2>
            </div>
            <div>
              <p>
                O painel junta os posts da semana num link. O cliente aprova pelo celular, e o
                registro guarda quem aprovou o quê.
              </p>
              <div className="actions">
                <a className="button" href={PANEL}>
                  Conhecer o painel
                </a>
              </div>
            </div>
          </section>
        )}

        <section className="closing">
          <div>
            <Mark />
            <h2>Confira antes de publicar.</h2>
          </div>
          <div>
            <p>Escolha a foto ou o vídeo e veja o que cada rede consegue ler nele.</p>
            <div className="actions">
              <button type="button" className="button" onClick={pick}>
                Conferir um arquivo
              </button>
              <a className="button ghost" href={REPO}>
                Ver o código
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap">
          <div className="foot">
            <div>
              <p className="brand">
                <Mark />
                <span>
                  oryns <b>cleanpost</b>
                </span>
              </p>
              <p className="motto">Confira o rótulo antes do post.</p>
            </div>
            <div>
              <h2>CleanPost</h2>
              <a href="#como">Como funciona</a>
              <a href="#redes">Regras das redes</a>
              <a href="#errado">Rótulo errado</a>
              <a href="#perguntas">Perguntas</a>
            </div>
            <div>
              <h2>Para desenvolver</h2>
              <a href={REPO}>GitHub</a>
              <a href={`${REPO}#api`}>API</a>
              <a href={`${REPO}/releases`}>Versões</a>
              <a href={`${REPO}/issues`}>Avisar de um erro</a>
            </div>
            <div>
              <h2>Usar</h2>
              <a href="#conferir">Conferir um arquivo</a>
              <a href={`${REPO}/releases/latest`}>App para Mac</a>
              <a href={`${REPO}#no-terminal`}>Terminal</a>
              <a href={`${REPO}#n8n-e-make`}>n8n e Make</a>
            </div>
          </div>
          <p className="legal">
            Projeto de código aberto, com licença MIT. Não tem ligação com as redes citadas e não é
            orientação jurídica. A página é hospedada no GitHub, que registra os acessos.
          </p>
        </div>
      </footer>
    </>
  )
}
