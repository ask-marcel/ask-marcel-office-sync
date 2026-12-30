import { expect, it } from 'bun:test';
import { inQueueOrder } from './mail-queue.ts';

it('new conversations come first, then those of an earlier run, then those that failed, each one time', () => {
  const queue = { found: ['new-1', 'old-2', 'new-2'], held: ['old-1', 'old-2', 'old-1'], failed: ['bad', 'old-1', 'new-1'] };

  expect(inQueueOrder(queue, () => false)).toStrictEqual(['new-1', 'new-2', 'old-1', 'old-2', 'bad']);
});

it('one that was slow before comes after all the others, wherever it stood', () => {
  const slow = new Set(['new-1', 'old-1']);

  expect(inQueueOrder({ found: ['new-1', 'new-2'], held: ['old-1', 'old-2'], failed: ['bad'] }, (id) => slow.has(id))).toStrictEqual(['new-2', 'old-2', 'bad', 'new-1', 'old-1']);
});
