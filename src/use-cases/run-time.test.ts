import { expect, it } from 'bun:test';
import { createRunTime, waitingNotes } from './run-time.ts';

const at = (limitMs?: number): { readonly time: ReturnType<typeof createRunTime>; readonly set: (ms: number) => void } => {
  let now = 0;
  const set = (ms: number): void => {
    now = ms;
  };
  return { time: createRunTime(() => now, limitMs), set };
};

it('mail ends by itself at half of the run and is stopped a little later, so the other sources get their turn', () => {
  const { time, set } = at(1000);
  const [mail, group] = [time.of('mailbox'), time.of('group')];
  const ends = (ms: number): ReadonlyArray<unknown> => {
    set(ms);
    return [mail?.isOver(), group?.isOver(), time.leftFor('mailbox'), time.leftFor('calendar')];
  };

  expect(ends(499)).toStrictEqual([false, false, 101, 501]);
  expect(ends(500)).toStrictEqual([true, false, 100, 500]);
  expect(ends(899)).toStrictEqual([true, false, -299, 101]);
  expect(ends(900)).toStrictEqual([true, true, -300, 100]);
});

it('one conversation has less than a third of the run, and never more than its source', () => {
  const { time, set } = at(1000);
  const first = time.of('mailbox')?.ofThread();
  set(250);
  const second = time.of('mailbox')?.ofThread();
  const ends = (ms: number): ReadonlyArray<unknown> => {
    set(ms);
    return [first?.(), second?.()];
  };

  expect(ends(299)).toStrictEqual([false, false]);
  expect(ends(300)).toStrictEqual([true, false]);
  expect(ends(500)).toStrictEqual([true, true]);
});

it('a run with no limit stops nothing', () => {
  const { time, set } = at();
  set(10_000_000);

  expect([time.of('mailbox'), time.leftFor('mailbox')]).toStrictEqual([undefined, undefined]);
});

it('what waited is one line, in the words of its source', () => {
  const reason = 'not read yet, because the time of its source in this run was over: the next run goes on';

  expect([waitingNotes(0, 'threads'), waitingNotes(1, 'threads'), waitingNotes(2, 'conversations')]).toStrictEqual([
    [],
    [{ path: '1 thread', reason }],
    [{ path: '2 conversations', reason }],
  ]);
});
