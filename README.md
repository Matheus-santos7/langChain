# Agente de agendamento de consultas

API que recebe um pedido em texto livre, descobre se a pessoa quer **marcar** ou **cancelar** uma consulta, executa a ação e responde em linguagem natural.

`TypeScript` · `LangGraph` · `LangChain` · `Fastify` · `Zod` · `OpenRouter`

> Projeto de estudo de IA aplicada para devs. A base é do material de aula de Erick Wendel.

## Como funciona

```mermaid
flowchart LR
    A([Pedido]) --> B[identifyIntent]
    B -->|marcar| C[schedule]
    B -->|cancelar| D[cancel]
    B -->|não entendeu| E[message]
    C --> E
    D --> E
    E --> F([Resposta])
```

| Etapa | O que faz |
| --- | --- |
| `identifyIntent` | O modelo extrai intenção, profissional, data, paciente e motivo, no formato de um schema Zod |
| `schedule` | Confere os campos obrigatórios e marca, se o horário estiver livre |
| `cancel` | Confere os campos obrigatórios e cancela, se a consulta existir |
| `message` | O modelo escreve a resposta, de sucesso ou de erro |

O modelo só interpreta o pedido e escreve a resposta. Quem decide se o horário está livre é o código.

## Rodar no computador

Precisa de Node.js 24.10 ou mais novo e de uma chave da [OpenRouter](https://openrouter.ai/keys).

```bash
git clone https://github.com/Matheus-santos7/langChain.git
cd langChain
npm install
echo "OPENROUTER_API_KEY=sua-chave" > .env
npm run dev
```

O servidor sobe em `http://localhost:3002`. Para testar:

```bash
curl -X POST http://localhost:3002/chat \
  -H 'Content-Type: application/json' \
  -d '{"question": "Sou Maria Santos e quero marcar com o Dr. Alicio da Silva amanhã às 16h"}'
```

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Sobe a API e reinicia a cada mudança |
| `npm run test:e2e` | Testa o fluxo com chamadas reais ao modelo; precisa da chave |
| `npm run langgraph:serve` | Abre o grafo no LangGraph Studio |

## Limites

- As consultas ficam só na memória e somem quando o servidor reinicia.
- Os profissionais são fixos, em `src/services/appointmentService.ts`.
- O modelo é gratuito e pode mudar ou sair do ar. A troca é feita em `src/config.ts`.
