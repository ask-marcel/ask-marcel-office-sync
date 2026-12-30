import { expect, it } from 'bun:test';
import { linesOf } from './lines-of.ts';

const streamOf = (...parts: ReadonlyArray<Uint8Array>): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start: (controller) => {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });

it('each line comes whole, also when it comes in parts and a letter is cut in two', async () => {
  const bytes = new TextEncoder().encode('one\ntwö\n\nthree\nno line');
  const parts = [bytes.slice(0, 2), bytes.slice(2, 7), bytes.slice(7, 12), bytes.slice(12)];

  expect(await Array.fromAsync(linesOf(streamOf(...parts)))).toStrictEqual(['one', 'twö', '', 'three']);
});
