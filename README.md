# finSight

finSight is a terminal agent for financial research. You ask a question, it calls tools for prices and statements, keeps a scratchpad of what it found, and answers from those results.

It is for learning and research. It is not investment, tax, or legal advice, and it can be wrong or out of date.

![finSight terminal session](docs/terminal.jpg)

## How a question is answered

The CLI sends your question to the agent with recent turns from the same session. The agent calls the model with tools bound. Tool calls run, and each result is appended to the conversation and written to a scratchpad. A model turn with no tool calls is the answer. The loop stops after 10 steps. If it hits that limit, one last call runs with tools turned off and answers from the results already gathered.

```mermaid
flowchart TD
  question[Question in the terminal] --> cli[CLI]
  cli --> loop[Agent loop]
  loop --> model[Model with tools]
  model -->|tool calls| executor[Tool executor]
  executor --> scratchpad[Scratchpad JSONL]
  executor --> context[Append results and trim context]
  context --> loop
  model -->|no tool calls| answer[Answer]
  answer --> cli
  loop -->|10 steps reached| final[Final call without tools]
  final --> cli
```

Read-only tools in one turn run together. If the thread gets too large, older tool results are cleared from context. The scratchpad file is kept. Repeating a tool with the same arguments adds a warning back into the loop.

Each query writes a JSONL log under `.finSight/scratchpad/`. Entries are `init`, `thinking`, and `tool_result`.

## Layout

| Path | Role |
| --- | --- |
| `src/index.ts` | Loads `.env` and starts the session. |
| `src/cli.ts` | Prints thinking, tool calls, and the answer. |
| `src/agent/` | Loop, prompt, scratchpad, and context trimming. |
| `src/model/llm.ts` | OpenAI-compatible chat client. |
| `src/tools/` | Prices, financial statements, and optional web search. |

## Prerequisites

- Node.js 22 or newer
- An API key for an OpenAI-compatible model endpoint

Market data uses [Financial Datasets](https://financialdatasets.ai) when that key is set, and Yahoo Finance otherwise. Web search is optional.

## Setup

```bash
npm install
cp env.example .env
```

Put keys in `.env`. Do not commit that file.

| Variable | Used for |
| --- | --- |
| `OPENAI_API_KEY` | Required. Also works with any OpenAI-compatible endpoint. |
| `OPENAI_BASE_URL` | Default `https://api.openai.com/v1`. |
| `OPENAI_MODEL` | Default `gpt-4o-mini`. |
| `FINANCIAL_DATASETS_API_KEY` | Preferred source for prices and statements. |
| `EXASEARCH_API_KEY` | Web search. Tried first when set. |
| `TAVILY_API_KEY` | Web search fallback. |

## Run

```bash
npm start
```

One question:

```bash
node src/index.ts "How has Apple's annual revenue changed?"
```

Watch mode:

```bash
npm run dev
```

Inside the session:

| Command | What it does |
| --- | --- |
| `/model NAME` | Switch the model |
| `/help` | Show usage |
| `/quit` | Exit |

## Tools

| Tool | What it gathers |
| --- | --- |
| `get_stock_price` | Latest price and recent bars |
| `get_financials` | Income statement, balance sheet, or cash flow |
| `web_search` | News and context. Added only when an Exa or Tavily key is set. |

## Checks

```bash
npm test
npm run typecheck
```
