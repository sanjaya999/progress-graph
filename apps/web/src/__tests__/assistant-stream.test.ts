import { describe, expect, it } from 'vitest';
import { normalizeUsage, ProviderError, providerErrorMessage, ReplyAssembler, SseParser } from '@/lib/assistant/stream';

describe('SseParser', () => {
  it('reassembles events split at any byte, including inside CRLF pairs', () => {
    const stream = 'data: {"a":1}\r\n\r\n: keep-alive\r\n\r\nevent: x\ndata: {"b":\ndata: 2}\n\ndata: [DONE]\n\n';
    for (const size of [1, 2, 3, 7, stream.length]) {
      const parser = new SseParser();
      const events: string[] = [];
      for (let index = 0; index < stream.length; index += size) events.push(...parser.push(stream.slice(index, index + size)));
      events.push(...parser.end());
      expect(events).toEqual(['{"a":1}', '{"b":\n2}', '[DONE]']);
    }
  });

  it('flushes a final event that has no trailing blank line', () => {
    const parser = new SseParser();
    expect(parser.push('data: {"last":true}')).toEqual([]);
    expect(parser.end()).toEqual(['{"last":true}']);
  });
});

describe('ReplyAssembler', () => {
  const chunk = (delta: object, extra: object = {}) => ({ choices: [{ index: 0, delta }], ...extra });

  it('assembles parallel tool calls by index and returns text deltas', () => {
    const reply = new ReplyAssembler(10_000);
    expect(reply.push(chunk({ content: 'Let me ' }))).toBe('Let me ');
    expect(reply.push(chunk({ content: 'check.' }))).toBe('check.');
    reply.push(chunk({ tool_calls: [{ index: 1, id: 'b', function: { name: 'list_goals', arguments: '{"date' } }] }));
    reply.push(chunk({ tool_calls: [{ index: 0, id: 'a', function: { name: 'get_overview', arguments: '' } }] }));
    reply.push(chunk({ tool_calls: [{ index: 1, function: { arguments: 'Key":"2026-12-05"}' } }] }));
    reply.push({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 9, prompt_tokens_details: { cached_tokens: 64 } } });

    expect(reply.finish('call_3')).toEqual({
      content: 'Let me check.',
      toolCalls: [
        { id: 'a', type: 'function', function: { name: 'get_overview', arguments: '{}' } },
        { id: 'b', type: 'function', function: { name: 'list_goals', arguments: '{"dateKey":"2026-12-05"}' } },
      ],
      usage: { promptTokens: 100, completionTokens: 9, cachedTokens: 64 },
      finishReason: null,
    });
  });

  it('names calls that arrive without ids, without an index, or with a repeated id', () => {
    const reply = new ReplyAssembler(10_000);
    reply.push(chunk({ tool_calls: [{ function: { name: 'a', arguments: '{}' } }, { id: 'x', function: { name: 'b', arguments: '{}' } }] }));
    reply.push(chunk({ tool_calls: [{ index: 2, id: 'x', function: { name: 'c', arguments: {} } }] }));
    expect(reply.finish('call_7').toolCalls.map(({ id }) => id)).toEqual(['call_7_0', 'x', 'call_7_2']);
  });

  it('reads a non-streamed completion and rejects error chunks and oversized replies', () => {
    const whole = new ReplyAssembler(10_000);
    whole.push({ choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] });
    expect(whole.finish('c')).toMatchObject({ content: 'Hi', finishReason: 'stop' });

    expect(() => new ReplyAssembler(10).push({ error: { message: 'Rate limited' } })).toThrow(new ProviderError('Rate limited'));
    expect(() => new ReplyAssembler(5).push(chunk({ content: 'too long' }))).toThrow('too long');
  });
});

describe('normalizeUsage', () => {
  it('reads cached tokens from each provider dialect', () => {
    expect(normalizeUsage({ prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 8 } }))
      .toEqual({ promptTokens: 10, completionTokens: 2, cachedTokens: 8 });
    expect(normalizeUsage({ prompt_tokens: 10, completion_tokens: 2, prompt_cache_hit_tokens: 6, prompt_cache_miss_tokens: 4 }))
      .toEqual({ promptTokens: 10, completionTokens: 2, cachedTokens: 6 });
    expect(normalizeUsage({ prompt_tokens: 10, completion_tokens: 2, cache_read_input_tokens: 5 }))
      .toEqual({ promptTokens: 10, completionTokens: 2, cachedTokens: 5 });
    expect(normalizeUsage({ prompt_tokens: 10, prompt_tokens_details: null })).toEqual({ promptTokens: 10, completionTokens: 0, cachedTokens: 0 });
    expect(normalizeUsage({ prompt_tokens: 4, prompt_tokens_details: { cached_tokens: 9 } })?.cachedTokens).toBe(4);
    expect(normalizeUsage(null)).toBeNull();
  });
});

describe('providerErrorMessage', () => {
  it('finds the message in common error bodies', () => {
    expect(providerErrorMessage({ error: { message: 'Invalid API key' } })).toBe('Invalid API key');
    expect(providerErrorMessage([{ error: { code: 400, message: 'Bad model' } }])).toBe('Bad model');
    expect(providerErrorMessage({ error: 'nope' })).toBe('nope');
    expect(providerErrorMessage({ message: 'Unauthorized' })).toBe('Unauthorized');
    expect(providerErrorMessage('')).toBeUndefined();
  });
});
