import { describe, expect, it } from 'bun:test';
import { answerBodies, exchangeOver } from './body-child.ts';

const talk = async (lines: ReadonlyArray<string>, registry?: Parameters<typeof answerBodies>[1]): Promise<ReadonlyArray<unknown>> => {
  const [left, said]: [string[], string[]] = [[...lines], []];
  await answerBodies({ say: (line) => said.push(line), next: async () => left.shift() }, registry);
  return said.map((line) => JSON.parse(line) as unknown);
};

const request = (command: string): string => JSON.stringify({ command, params: { id: 'a' }, methods: ['get'] });

describe('the program that converts the bodies of messages', () => {
  it('it asks its parent for each call, answers with what the command gave, and ends with its input', async () => {
    const reading = {
      read: { execute: async (graph: unknown, { id }: Record<string, string>) => (graph as { get: (path: string, more: object) => Promise<unknown> }).get(`/m/${id}`, { a: 1 }) },
    };

    expect(await talk([request('read'), '{"ok":true,"value":"text"}'], reading)).toStrictEqual([
      { ready: true },
      { ask: 'get', args: ['/m/a', { a: 1 }] },
      { done: { ok: true, value: 'text' } },
    ]);
  });

  it('a run that ends while a command waits, a command that is not there and one that throws are failures', async () => {
    const registry = {
      read: { execute: async (graph: unknown) => (graph as { get: () => Promise<unknown> }).get() },
      broken: {
        execute: async () => {
          throw new Error('no text');
        },
      },
    };
    const failed = (message: string): unknown => ({ done: { ok: false, error: { type: 'api_error', message } } });

    expect(await talk([request('read')], registry)).toContainEqual(failed('the run ended'));
    expect(await talk([request('none'), request('broken')], registry)).toStrictEqual([{ ready: true }, failed('the library has no none'), failed('no text')]);
  });

  it('reads its input line by line to the end, and writes each answer as a line at once', async () => {
    const [written, flushes]: [string[], string[]] = [[], []];
    const out = {
      write: (text: string) => written.push(text),
      flush: () => {
        flushes.push(written.at(-1) ?? '');
        return 0;
      },
    };
    const known = { read: { execute: async (_graph: unknown, { id }: Record<string, string>) => ({ ok: true, value: id }) } };

    await answerBodies(exchangeOver(new Blob([`${request('read')}\n${request('none')}\n`]).stream(), out), known);

    expect(written).toStrictEqual([
      '{"ready":true}\n',
      '{"done":{"ok":true,"value":"a"}}\n',
      '{"done":{"ok":false,"error":{"type":"api_error","message":"the library has no none"}}}\n',
    ]);
    expect(flushes).toStrictEqual(written);
  });
});
