import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ScriptedReply {
  text?: string;
  toolCalls?: Array<{ name: string; arguments: string | object; id?: string }>;
  usage?: Record<string, unknown>;
}

/** Splits a string into pieces of `size` characters. */
function pieces(text: string, size: number) {
  const out: string[] = [];
  for (let index = 0; index < text.length; index += size) out.push(text.slice(index, index + size));
  return out;
}

function sse(reply: ScriptedReply) {
  const chunk = (delta: object, extra: object = {}) =>
    ({ id: 'chatcmpl-1', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: null }], ...extra });
  const events: object[] = [chunk({ role: 'assistant', content: '' })];
  for (const text of pieces(reply.text ?? '', 4)) events.push(chunk({ content: text }));
  (reply.toolCalls ?? []).forEach((call, index) => {
    const args = typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments);
    const [first, ...rest] = pieces(args, Math.max(1, Math.ceil(args.length / 3)));
    events.push(chunk({ tool_calls: [{ index, id: call.id ?? `call_${index}`, type: 'function', function: { name: call.name, arguments: first ?? '' } }] }));
    for (const part of rest) events.push(chunk({ tool_calls: [{ index, function: { arguments: part } }] }));
  });
  events.push({ id: 'chatcmpl-1', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: reply.toolCalls ? 'tool_calls' : 'stop' }] });
  // Usage arrives last with no choices, as OpenAI sends it with include_usage.
  events.push({ id: 'chatcmpl-1', object: 'chat.completion.chunk', choices: [], usage: reply.usage ?? {
    prompt_tokens: 1200, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 1024 },
  } });
  return `${events.map((event) => `data: ${JSON.stringify(event)}\r\n\r\n`).join('')}data: [DONE]\r\n\r\n`;
}

/** An OpenAI-compatible server that replays scripted replies and records every request body. */
export async function startFakeProvider() {
  const bodies: string[] = [];
  const script: ScriptedReply[] = [];

  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (part: string) => { body += part; });
    request.on('end', async () => {
      if (request.method === 'GET' && request.url === '/v1/models') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ object: 'list', data: [{ id: 'model-b' }, { id: 'model-a' }] }));
        return;
      }
      if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
        response.writeHead(404).end();
        return;
      }
      bodies.push(body);
      const reply = script.shift();
      if (!reply) {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: { message: 'No scripted reply left' } }));
        return;
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      // Odd-sized writes split lines and CRLF pairs across network chunks.
      for (const part of pieces(sse(reply), 37)) {
        response.write(part);
        await new Promise((resolve) => setImmediate(resolve));
      }
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    bodies,
    reply(...replies: ScriptedReply[]) {
      script.push(...replies);
    },
    pending: () => script.length,
    /** Drops unused replies and returns how many there were. */
    reset: () => script.splice(0).length,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export type FakeProvider = Awaited<ReturnType<typeof startFakeProvider>>;

/** The `messages` array of a recorded request body, as raw text. */
export function messagesText(body: string) {
  return body.slice(body.indexOf('"messages":[') + '"messages":'.length, -1);
}
