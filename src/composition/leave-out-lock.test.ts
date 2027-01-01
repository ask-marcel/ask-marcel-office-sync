import { describe, expect, it } from 'bun:test';
import { LEFT_OUT_LOCK, parseLeftOut, serializeLeftOut } from '../domain/left-out-mail.ts';
import type { LeftOutEntry } from '../domain/left-out-mail.ts';
import { emptyMailboxState, serializeMailboxState } from '../domain/mail-state.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLockFileFake } from '../test-helpers/lock-file-fake.ts';
import type { LockFileFakeSeed } from '../test-helpers/lock-file-fake.ts';
import { createHoldStore } from '../use-cases/hold-store.ts';
import { runLeaveOut } from './leave-out.ts';

const LIST = 'kb/.left-out.json';
const STATE = 'kb/Mailbox/.sync-state.json';
const OTHER = `${JSON.stringify({ pid: 7, started: '2026-12-31T19:59:59.000Z', command: 'leave-out' })}\n`;
const senderOf = (name: string): LeftOutEntry => ({ kind: 'sender', address: `${name}@contoso.com`, since: '2026-12-31' });

type Desk = {
  readonly files: FilesFake;
  readonly waits: number[];
  readonly run: (name: string, undo?: boolean) => Promise<{ readonly text: string; readonly code: number }>;
  readonly addresses: () => ReadonlyArray<string>;
};

// One folder and its lock, for commands that run at the same moment. `onWait` is what happens while one of them waits.
const deskWith = (list: ReadonlyArray<LeftOutEntry>, seed: LockFileFakeSeed = {}, onWait: (free: () => void) => void = () => undefined): Desk => {
  const files = createFilesFake({ texts: { [STATE]: serializeMailboxState(emptyMailboxState()), [LIST]: serializeLeftOut(list) } });
  const [lock, clock, waits] = [createLockFileFake(seed), createClockFake('2026-12-31T20:00:00.000Z'), [] as number[]];
  const wait = async (ms: number): Promise<void> => {
    waits.push(ms);
    onWait(() => (lock.text = undefined));
    await Promise.resolve();
  };
  let pid = 100;
  return {
    files,
    waits,
    run: async (name, undo = false) => {
      pid += 1;
      const hold = createHoldStore({ lock, alive: () => true, pid, clock, kbRoot: 'kb', file: LEFT_OUT_LOCK });
      return runLeaveOut({ files, clock, kbRoot: 'kb', timezone: 'UTC', hold, wait }, { leaveOut: { kind: 'address', address: `${name}@contoso.com` }, undo });
    },
    addresses: () => {
      const read = parseLeftOut(files.written.get(LIST) ?? '');
      return read.ok ? read.value.flatMap((entry) => (entry.kind === 'sender' ? [entry.address] : [])).toSorted((a, b) => a.localeCompare(b)) : [];
    },
  };
};

describe('two leave-out commands at the same moment', () => {
  it('both entries are in the list', async () => {
    const desk = deskWith([]);

    const told = await Promise.all([desk.run('a'), desk.run('b'), desk.run('c')]);

    expect(told.map(({ code }) => code)).toEqual([0, 0, 0]);
    expect(desk.addresses()).toEqual(['a@contoso.com', 'b@contoso.com', 'c@contoso.com']);
  });

  it('an undo brings back nothing that the other one took out, and keeps what it put in', async () => {
    const desk = deskWith([senderOf('a'), senderOf('b')]);

    await Promise.all([desk.run('a', true), desk.run('b', true), desk.run('c')]);

    expect(desk.addresses()).toEqual(['c@contoso.com']);
  });

  it('the second one of two that say the same finds it done, and writes nothing', async () => {
    const desk = deskWith([]);

    const told = await Promise.all([desk.run('a'), desk.run('a')]);

    expect(told.map(({ text }) => text.slice(0, 15)).toSorted((a, b) => a.localeCompare(b))).toEqual(['Left out since ', 'Left out: mail ']);
    expect(desk.files.writeLog).toEqual([LIST]);
  });
});

describe('a list that another command holds', () => {
  it('waits for it a moment', async () => {
    const desk = deskWith([], { text: OTHER }, (free) => free());

    expect((await desk.run('a')).code).toBe(0);
    expect(desk.waits).toEqual([250]);
  });

  it('stops after five seconds with the exit code of a folder in use, names the lock file, and writes nothing', async () => {
    const desk = deskWith([], { text: OTHER });

    const { text, code } = await desk.run('a');

    expect(code).toBe(4);
    expect(text).toStartWith('kb is in use by ask-marcel-office-sync process 7 (leave-out, started 2026-12-31T19:59:59.000Z).');
    expect(text).toEndWith('delete kb/.left-out.lock.');
    expect(desk.waits).toHaveLength(19);
    expect(desk.files.writeLog).toStrictEqual([]);
  });

  it('tries again when no lock can be made, and then stops with the reason', async () => {
    const desk = deskWith([], { failCreate: { kind: 'write-failed', path: 'kb', message: 'disk full' } });

    expect(await desk.run('a')).toEqual({ text: 'ask-marcel-office-sync cannot make kb/.left-out.lock: disk full', code: 1 });
    expect(desk.waits).toHaveLength(19);
  });

  it('does not write over a list that was damaged while it waited', async () => {
    const desk = deskWith([], { text: OTHER }, (free) => {
      desk.files.written.set(LIST, '{');
      free();
    });

    expect((await desk.run('a')).code).toBe(1);
    expect(desk.files.written.get(LIST)).toBe('{');
  });

  it('needs no lock to show the list, or when there is nothing to change', async () => {
    const desk = deskWith([senderOf('a')], { text: OTHER });

    expect([(await desk.run('a')).code, (await desk.run('b', true)).code]).toEqual([0, 0]);
    expect(desk.waits).toStrictEqual([]);
  });
});
