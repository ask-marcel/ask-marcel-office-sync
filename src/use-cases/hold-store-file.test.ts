import { expect, it } from 'bun:test';
import { watchingMessage } from '../domain/store-lock.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createLockFileFake } from '../test-helpers/lock-file-fake.ts';
import { createHoldStore } from './hold-store.ts';

// A lock of one file of the store, and not of the store itself.
const FILE = '.one.lock';
const ELSEWHERE = `${JSON.stringify({ pid: 7, started: '2027-01-01T08:00:00.000Z', command: 'leave-out', process: '2027-01-01', where: 'other' })}\n`;
const clock = createClockFake('2027-01-01T09:00:00.000Z');

it('each message names the lock file that the caller gave', async () => {
  const shown: string[] = [];
  const beat = {
    start: () => async () => undefined,
    look: async () => shown.length,
    pause: async () => {
      shown.push('looked');
    },
  };
  const hold = createHoldStore({
    lock: createLockFileFake({ text: ELSEWHERE }),
    alive: () => true,
    beat,
    show: (text) => shown.push(text),
    pid: 1,
    clock,
    kbRoot: 'kb',
    file: FILE,
  });

  const held = await hold('leave-out', async () => 'done');

  expect(held).toMatchObject({ ok: false, error: { kind: 'held', message: expect.stringContaining('delete kb/.one.lock') } });
  expect(shown[0]).toBe(watchingMessage('kb', FILE));
  expect(shown[0]).toContain('kb/.one.lock');
});

it('so does the one of a lock that another process takes at the same moment', async () => {
  const lock = createLockFileFake({ text: 'cut' });
  const taken = { ...lock, create: async () => ({ ok: true as const, value: 'exists' as const }), remove: async () => ({ ok: true as const, value: undefined }) };
  const hold = createHoldStore({ lock: taken, alive: () => false, pid: 1, clock, kbRoot: 'kb', file: FILE });

  expect(await hold('leave-out', async () => 'done')).toMatchObject({ error: { message: 'another process made kb/.one.lock at the same moment' } });
});
