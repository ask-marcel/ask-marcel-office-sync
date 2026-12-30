import { expect, it } from 'bun:test';
import { waitingNotes } from '../domain/waiting-reason.ts';
import { createRunTime, oneAtLeast } from './run-time.ts';

const at = (limitMs?: number, isMailAlone?: boolean): { readonly time: ReturnType<typeof createRunTime>; readonly set: (ms: number) => void } => {
  let now = 0;
  const set = (ms: number): void => {
    now = ms;
  };
  return { time: createRunTime(() => now, { limitMs, isMailAlone }), set };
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

it('mail alone has the whole run, since no source waits for its turn', () => {
  const { time, set } = at(1000, true);
  const mail = time.of('mailbox');
  set(899);
  const before = [mail?.isOver(), time.leftFor('mailbox')];
  set(900);

  expect([before, mail?.isOver()]).toStrictEqual([[false, 101], true]);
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

  expect([waitingNotes(0, 'threads'), waitingNotes(1, 'threads'), waitingNotes(2, 'conversations')]).toMatchObject([
    [],
    [{ path: '1 thread', reason }],
    [{ path: '2 conversations', reason }],
  ]);
});

it('a part is a share of the time that its source has left when it is asked for', () => {
  const { time, set } = at(1000);
  const mail = time.of('mailbox');
  const early = mail?.partOf(0.4);
  set(400);
  const late = mail?.partOf(0.4);
  const ends = (ms: number): ReadonlyArray<unknown> => {
    set(ms);
    return [early?.(), late?.()];
  };

  // 40 percent of 500, and then of the 100 that are left.
  expect([ends(199), ends(200), ends(439), ends(440)]).toStrictEqual([
    [false, false],
    [true, false],
    [true, false],
    [true, true],
  ]);
});

it('the time of the run is used up when the sources after mail must end, and never without a limit', () => {
  const { time, set } = at(1000);
  set(899);
  const before = time.isSpent();
  set(900);

  expect([before, time.isSpent(), at().time.isSpent()]).toStrictEqual([false, true, false]);
});

it('one thread is taken up in each run with a little time of its own, also when the time of its source is over', () => {
  const { time, set } = at(1000);
  set(550);
  const mail = time.of('mailbox');
  const one = mail && oneAtLeast(mail);
  expect([one?.isOver(), one?.isOver()]).toStrictEqual([false, true]);
  const [first, second] = [one?.ofThread(), one?.ofThread()];

  expect([first?.(), second?.()]).toStrictEqual([false, true]);
  set(599);
  expect(first?.()).toBe(false);
  set(600);
  expect(first?.()).toBe(true);
});
