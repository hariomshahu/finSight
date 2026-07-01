import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { loadEnv } from './env.ts';
import { createOpenAiClient } from './model/llm.ts';
import { createTools } from './tools/registry.ts';
import { Agent } from './agent/agent.ts';
import { HELP, parseCli, renderBanner, renderEvent, sessionPrompt } from './cli.ts';
import type { ChatMessage } from './types.ts';

loadEnv();

const options = parseCli(process.argv.slice(2));
if (options.help) {
  console.log(HELP);
  process.exit(0);
}

const apiKey = process.env.OPENAI_API_KEY ?? '';
if (!apiKey) {
  console.error('Set OPENAI_API_KEY in the environment or in a .env file. See env.example.');
  process.exit(1);
}

let model = options.model || process.env.OPENAI_MODEL || 'gpt-4o-mini';
const baseUrl = process.env.OPENAI_BASE_URL;
const tools = createTools();
const history: ChatMessage[] = [];

function createAgent(): Agent {
  return new Agent({
    llm: createOpenAiClient({ apiKey, baseUrl, model }),
    tools,
    history: history.slice(-6),
  });
}

async function ask(query: string): Promise<void> {
  let answer = '';
  for await (const event of createAgent().run(query)) {
    const text = renderEvent(event);
    if (text) answer = text;
  }
  history.push({ role: 'user', content: query });
  if (answer) history.push({ role: 'assistant', content: answer });
}

function handleCommand(line: string): boolean {
  if (line === '/quit' || line === '/exit') return false;
  if (line === '/help') {
    console.log(HELP);
    return true;
  }
  if (line.startsWith('/model')) {
    const next = line.slice('/model'.length).trim();
    if (!next) {
      console.log(model);
    } else {
      model = next;
      console.log(`Model set to ${model}`);
    }
    return true;
  }
  return true;
}

async function main(): Promise<void> {
  const color = process.stdout.isTTY === true && process.env.NO_COLOR === undefined;
  console.log(
    `\n${renderBanner({
      model,
      tools: tools.map((tool) => tool.name),
      color,
    })}\n`,
  );

  if (options.query) {
    await ask(options.query);
    return;
  }

  const rl = readline.createInterface({ input, output });
  try {
    while (true) {
      const line = (await rl.question(sessionPrompt(color))).trim();
      if (!line) continue;
      if (line.startsWith('/')) {
        if (line === '/quit' || line === '/exit') break;
        handleCommand(line);
        continue;
      }
      await ask(line);
    }
  } finally {
    rl.close();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
