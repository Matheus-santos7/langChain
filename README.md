# LangGraph  — roteador de comandos

API HTTP em Fastify que recebe uma frase, classifica a intenção e transforma o texto. O fluxo não é uma cadeia linear de prompts: é um **grafo de estados** (LangGraph) com um nó de roteamento e ramos condicionais.

Este repositório serve como material de estudo: cada arquivo tem uma responsabilidade pequena e o grafo cabe numa página. Use-o para lembrar *o que* cada peça faz e *por que* ela existe.

## O que o projeto faz

Você envia uma pergunta em JSON. O grafo:

1. Lê a última mensagem.
2. Decide o comando (`uppercase`, `lowercase` ou `unknown`) com regras simples de string — **não chama LLM**.
3. Transforma o texto (ou devolve uma mensagem de ajuda).
4. Anexa a resposta ao histórico e devolve o `output`.

Exemplos:


| Entrada                | Comando     | Saída                                                                  |
| ---------------------- | ----------- | ---------------------------------------------------------------------- |
| `make this uppercase`  | `uppercase` | `MAKE THIS UPPERCASE`                                                  |
| `CONVERT TO lowercase` | `lowercase` | `convert to lowercase`                                                 |
| `hey there`            | `unknown`   | `Unknown command. Try 'make this uppercase' or 'convert to lowercase'` |


A regra de classificação é: se o texto (em minúsculas) contém `upper` → maiúsculas; senão, se contém `lower` → minúsculas; senão → fallback.

## Conceitos que este código ilustra

- **Estado do grafo** — um objeto compartilhado que cada nó lê e devolve atualizado (`messages`, `output`, `command`).
- **Nó** — função pura `(state) => state`. Sem efeito colateral de rede neste exemplo.
- **Aresta condicional** — depois de `identifyIntent`, o próximo nó depende de `state.command`.
- **Schema Zod** — o estado é um schema, não um tipo solto. O LangGraph usa isso para serializar `messages`.
- **HTTP na frente do grafo** — Fastify só traduz request/response; a lógica vive no grafo.



## Pré-requisitos

- Node.js 20+ (o `langgraph.json` assume 20; o `dev` também roda em versões mais novas).
- npm (o `package-lock.json` é a fonte da verdade das versões).
- Não misture npm e pnpm neste repositório: lockfiles diferentes geram árvores incompatíveis.



## Início rápido

```bash
npm install
```

Crie um `.env` na raiz (o script `dev` usa `--env-file .env`). O tracing é opcional:

```env
LANGSMITH_API_KEY=
LANGCHAIN_TRACING_V2=false
LANGCHAIN_PROJECT=
```

Suba o servidor:

```bash
npm run dev
```

A API escuta em `http://localhost:3002`. Teste:

```bash
curl localhost:3002/chat \
  --data '{"question": "uppercase this"}' \
  -H "Content-Type: application/json"
```

A pergunta precisa ter **pelo menos 5 caracteres** (validação do Fastify). Abaixo disso a API responde 400.

## Comandos


| Comando                   | O que faz                                                                              |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `npm run dev`             | Sobe o Fastify com `--watch` e debugger na porta `9229`. Recarrega ao salvar arquivos. |
| `npm test`                | Roda os testes e2e em `tests/` (Node Test Runner).                                     |
| `npm run test:dev`        | Igual ao test, com `--watch` e inspect.                                                |
| `npm run langgraph:serve` | Sobe o LangGraph Studio / CLI apontando para `langgraph.json`.                         |


Debug no VS Code: o inspect já vem ligado no `dev`. Anexe o debugger em `ws://127.0.0.1:9229`.

## Arquitetura

```
request POST /chat
        │
        ▼
   Fastify (server.ts)
        │  graph.invoke({ messages: [HumanMessage] })
        ▼
   StateGraph (graph.ts)
        │
        ▼
 identifyIntent ──┬── uppercase ──┐
                  ├── lowercase ──┼── chatResponse ──► END
                  └── fallback  ──┘
        │
        ▼
   response.output (string)
```



### Camadas


| Camada  | Arquivo                                   | Papel                                                 |
| ------- | ----------------------------------------- | ----------------------------------------------------- |
| Entrada | `src/index.ts`                            | Liga o HTTP em `0.0.0.0:3002`.                        |
| HTTP    | `src/server.ts`                           | Rota `POST /chat`, validação do body, `graph.invoke`. |
| Grafo   | `src/graph/graph.ts`                      | Schema do estado, nós, arestas, `compile()`.          |
| Nós     | `src/graph/nodes/*.ts`                    | Um arquivo por passo.                                 |
| Studio  | `src/graph/factory.ts` + `langgraph.json` | Exporta o grafo para o CLI da LangGraph.              |
| Testes  | `tests/router.e2e.test.ts`                | Bate na API com `app.inject` (sem rede).              |


O grafo é compilado **uma vez** em `server.ts` (`const graph = buildGraph()`). Todos os requests reutilizam a mesma instância.

## O estado (`GraphState`)

Definido em `src/graph/graph.ts`:


| Campo      | Tipo                                    | Para que serve                                                                                                 |
| ---------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `messages` | `BaseMessage[]`                         | Histórico no formato LangChain. Marcado com `MessagesZodMeta` para o LangGraph tratar como canal de mensagens. |
| `output`   | `string`                                | Texto que a API devolve. Cada nó de transformação escreve aqui.                                                |
| `command`  | `'uppercase' | 'lowercase' | 'unknown'` | Resultado do roteador. As arestas condicionais leem só este campo.                                             |


`withLangGraph(..., MessagesZodMeta)` diz ao runtime: este campo é a lista de mensagens do grafo, não um array qualquer. Sem isso, o Studio e o checkpoint não serializam o histórico corretamente.

O import `zod/v3` existe porque o Zod 4 está instalado, mas o helper do LangGraph ainda espera a API v3.

## Nós, um a um



### `identifyIntent`

Lê `state.messages.at(-1)?.text`. Preenche `command` e copia o texto bruto para `output` (os nós seguintes transformam `output`, não a mensagem original).

### `uppercase` / `lowercase`

Aplicam `.toUpperCase()` / `.toLowerCase()` em `output`.

### `fallback`

Ignora o texto do usuário e grava a mensagem de ajuda em `output`.

### `chatResponse`

Converte `output` num `AIMessage` e anexa em `messages`. É o último passo antes do `END`: o HTTP lê `response.output`, mas o histórico fica consistente se você inspecionar o estado no Studio.

## Aresta condicional

Depois de `identifyIntent`, o roteador **não** é um `if` espalhado nos nós. É um mapa explícito:

```ts
.addConditionalEdges(
  "identifyIntent",
  (state) => { /* retorna 'uppercase' | 'lowercase' | 'fallback' */ },
  {
    uppercase: 'uppercase',
    lowercase: 'lowercase',
    fallback: 'fallback',
  }
)
```

O terceiro argumento lista os destinos permitidos. Se o roteador devolver um nome que não está nesse mapa, o grafo quebra na compilação/execução — isso é intencional.

Todos os três ramos convergem em `chatResponse`.

## API

`POST /chat`

```json
{ "question": "make this uppercase" }
```

- Body JSON obrigatório.
- `question`: string com `minLength: 5`.
- Sucesso: `200` e o corpo é o texto puro (`response.output`), não um JSON envelopado.
- Erro interno: `500` (hoje sem body; o erro vai para o `console`).

O servidor monta `new HumanMessage(question)` e chama `graph.invoke`. Só o campo `messages` é passado; `output` e `command` nascem nos nós.

## Testes

Os testes em `tests/router.e2e.test.ts` usam `node:test` + `app.inject` do Fastify: sobem a app em memória, sem porta.

Cobertura atual:

1. Frase com `upper` → texto em maiúsculas.
2. Frase com `lower` → texto em minúsculas.
3. Frase sem as duas palavras → mensagem de fallback.

Rodar:

```bash
npm test
```



## LangGraph Studio / CLI

`langgraph.json` registra o grafo `agent` em `./src/graph/factory.ts:graph`.

```bash
npm run langgraph:serve
```

Útil para ver o desenho dos nós, o estado a cada passo e o histórico de `messages`. O Fastify **não** é necessário para isso: o CLI instancia o grafo direto.

## Como estender (roteiro)

1. **Novo comando** — acrescente o valor no `z.enum` de `command`.
2. **Novo nó** — crie `src/graph/nodes/meuNo.ts` com `(state: GraphState) => GraphState`.
3. **Registre** — `.addNode('meuNo', meuNo)` em `graph.ts`.
4. **Roteie** — trate o caso em `identifyIntent` e no `switch` das arestas condicionais; inclua a chave no mapa.
5. **Feche o ramo** — `.addEdge('meuNo', 'chatResponse')`.
6. **Teste** — um caso em `tests/router.e2e.test.ts`.

Para trocar o classificador de string por um LLM, o lugar é só `identifyIntent`: o resto do grafo não precisa saber *como* o `command` foi decidido.

## Dependências (e por que cada uma)


| Pacote                 | Papel                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------- |
| `@langchain/langgraph` | `StateGraph`, `START`/`END`, arestas condicionais, `withLangGraph`.                    |
| `@langchain/core`      | Peer do LangGraph. A versão precisa satisfazer o peer (`^1.1.48` neste LangGraph 1.4). |
| `langchain`            | `HumanMessage`, `AIMessage` e tipos de mensagem.                                       |
| `zod`                  | Schema do estado.                                                                      |
| `fastify`              | HTTP + validação JSON Schema da rota.                                                  |


Declare no `package.json` tudo o que o seu código importa. Com npm/pnpm, dependência transitiva **não** é importável de forma confiável (`ERR_MODULE_NOT_FOUND`).

## Problemas comuns

`ERR_MODULE_NOT_FOUND: Cannot find package '@langchain/langgraph'`  
O pacote não está em `dependencies`. `npm install` / `pnpm i` só instala o que o `package.json` lista.

`ERESOLVE` **entre** `@langchain/langgraph` **e** `@langchain/core`  
O npm é rígido com peers. LangGraph 1.4 pede `@langchain/core@^1.1.48`. Mantenha o `core` alinhado (neste repo: `^1.2.8`) e use **um** gerenciador de pacotes.

`EADDRINUSE` **na porta**  
Outro processo (por exemplo um Next.js) já está na porta. Este app usa `3002` de propósito. Confira com `lsof -nP -iTCP:3002 -sTCP:LISTEN`.

**Misturar npm e pnpm**  
Gera `package-lock.json` e `pnpm-lock.yaml` divergentes. Fique com npm neste projeto.

## Estrutura de pastas

```
src/
  index.ts                 # bootstrap HTTP
  server.ts                # Fastify + POST /chat
  graph/
    graph.ts               # schema + wiring do StateGraph
    factory.ts             # export para o LangGraph CLI
    nodes/
      identifyIntentNode.ts
      upperCaseNode.ts
      lowerCaseNode.ts
      fallbackNode.ts
      chatResponseNode.ts
tests/
  router.e2e.test.ts
langgraph.json
```

