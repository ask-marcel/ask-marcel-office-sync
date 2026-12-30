import { describe, expect, it } from 'bun:test';
import { emptyCalendarState, serializeCalendarState } from '../domain/calendar-state.ts';
import { emptyMailboxState, serializeMailboxState } from '../domain/mail-state.ts';
import { err, ok } from '../domain/result.ts';
import { withCount } from '../infra/progress-bar.ts';
import { createSourceWaits } from '../infra/source-waits.ts';
import { renderSourceAlive, renderSourceStop } from '../presenter/render-picker.ts';
import { createCalendarReaderFake } from '../test-helpers/calendar-reader-fake.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createGroupReaderFake } from '../test-helpers/group-reader-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import { buildDeps } from './build-deps.ts';
import { readConfig } from './config.ts';
import { asksMailAlone, parseOptions, timeLimitOf } from './options.ts';
import type { Options } from './options.ts';
import { createWatchSources } from './watch-sources.ts';

const optionsOf = (...argv: ReadonlyArray<string>): Options => {
  const parsed = parseOptions(argv);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
};

const refusalOf = (...argv: ReadonlyArray<string>): string => {
  const parsed = parseOptions(argv);
  return parsed.ok ? '' : parsed.error.message;
};

describe('the option of the time', () => {
  it('is 29 minutes for an update that nobody watches, and none for one at a terminal', () => {
    expect([timeLimitOf(optionsOf('update'), false), timeLimitOf(optionsOf('update'), true)]).toStrictEqual([29, undefined]);
    expect([timeLimitOf(optionsOf('update', '--time-limit', '7'), false), timeLimitOf(optionsOf('update', '--time-limit', '7'), true)]).toStrictEqual([7, 7]);
    expect(timeLimitOf(optionsOf('update', '--time-limit', '0'), false)).toBeUndefined();
    expect([timeLimitOf(optionsOf(), false), timeLimitOf(optionsOf('--mailbox', '--yes'), false)]).toStrictEqual([undefined, undefined]);
  });

  it('an update of the mailbox alone has no other source to leave time for', () => {
    expect([['--only', 'mailbox'], ['--only', 'mailbox,calendar'], ['--skip', 'calendar'], []].map((words) => asksMailAlone(optionsOf('update', ...words)))).toStrictEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('is a whole number of minutes, and belongs to an update', () => {
    const wrong = (value: string): string => `--time-limit expects a whole number of minutes, or 0 for no limit, got: ${value}`;

    expect(['1.5', '-1', 'ten', ''].map((value) => refusalOf('update', '--time-limit', value))).toStrictEqual(['1.5', '-1', 'ten', ''].map(wrong));
    expect(refusalOf('--mailbox', '--time-limit', '5')).toBe('--time-limit works only with update');
  });

  it('is counted in milliseconds by the run', () => {
    const base = { env: {}, interactive: false, timezone: '', machineTimezone: 'UTC' };

    expect([readConfig({ ...base, timeLimitMinutes: 2 }).timeLimitMs, readConfig(base).timeLimitMs]).toStrictEqual([120_000, undefined]);
  });
});

describe('where the work is', () => {
  it('is told in numbers, never with the name of a file or a source, and only while a source counts', () => {
    const fake = createProgressFake();
    const progress = withCount(fake);
    const places = [progress.place()];
    const after = (act: () => void): void => {
      act();
      places.push(progress.place());
    };
    after(() => progress.start(40, 'Mailbox'));
    after(() => progress.step('a'));
    after(() => progress.detail('b', 'reading message 12 of 275'));
    after(() => progress.detail('b', 'reading Salaries.xlsx'));
    after(() => progress.detail('b', 'looking for the files of message 3 of 275'));
    after(() => progress.step('b'));
    after(() => progress.start(3, 'Mailbox, reading folders'));
    after(() => progress.detail('Inbox', '340 messages read'));
    after(() => progress.start(0, 'Calendar'));
    after(progress.done);

    expect(places).toStrictEqual([
      '',
      '0/40',
      '1/40',
      '1/40, reading message 12 of 275',
      '1/40, reading message 12 of 275',
      '1/40, looking for the files of message 3 of 275',
      '2/40',
      '0/3, reading folders',
      '0/3, reading folders, 340 messages read',
      '',
      '',
    ]);
    expect(fake.details).toHaveLength(4);
    expect(fake.dones).toHaveLength(1);
  });

  it('is in the line of a source that works, and in the line of one whose time was over', () => {
    const at = '2026-12-20T08:05:00Z';

    expect(renderSourceAlive(at, 'mailbox', 3, 40, '3/40, reading message 12 of 275')).toBe(`still: ${at} mailbox 3/40, reading message 12 of 275`);
    expect(renderSourceStop(at, 'mailbox', '3/40')).toBe(`stop: ${at} mailbox, its time in this run was over, at 3/40`);
    expect(renderSourceStop(at, 'mailbox', '')).toBe(`stop: ${at} mailbox, its time in this run was over`);
  });
});

describe('a source that is still at work when its time is over', () => {
  const waiting = (): { readonly waits: ReturnType<typeof createSourceWaits>; readonly stops: unknown[]; readonly pass: (ms: number) => void } => {
    let time = 0;
    const looks = new Set<() => void>();
    const stops: unknown[] = [];
    const waits = createSourceWaits({
      now: () => time,
      sleep: async () => undefined,
      every: (_ms, look) => {
        looks.add(look);
        return () => looks.delete(look);
      },
      silenceMs: 1_000_000,
      say: { wait: () => undefined, refused: () => undefined, alive: () => undefined, stop: (kind, isTime) => stops.push([kind, isTime]) },
    });
    const pass = (ms: number): void => {
      time += ms;
      for (const look of looks) look();
    };
    return { waits, stops, pass };
  };

  it('is stopped then and not before, and that says nothing of Microsoft', async () => {
    const { waits, stops, pass } = waiting();
    const never = waits.source('mailbox', async () => new Promise<string>(() => undefined), 30_000);
    pass(29_999);
    expect(stops).toStrictEqual([]);
    pass(1);

    expect(await never).toBeUndefined();
    expect(stops).toStrictEqual([['mailbox', true]]);
    // A source after a silent one has two minutes only. This one has its usual time.
    const next = waits.source('calendar', async () =>
      waits.asked(
        async () => new Promise<string>(() => undefined),
        () => true
      )
    );
    pass(3 * 60_000);
    expect(stops).toHaveLength(1);
    pass(1_000_000);
    expect(await next).toBeUndefined();
    expect(stops.at(-1)).toStrictEqual(['calendar', undefined]);
  });

  it('is a source that failed at its time, named with the place, and a later one is not begun', async () => {
    const started: string[] = [];
    let left = 5;
    const watch = createWatchSources({
      waits: {
        source: async (_kind, _work, leftMs) => {
          started.push(`left ${leftMs}`);
          left = 0;
          return undefined;
        },
      },
      states: { during: async (work) => ({ done: await work(), saved: ok(undefined) }) },
      started: (kind) => started.push(kind),
      stopped: () => started.push('stopped'),
      time: { leftFor: () => left },
      place: () => (started.includes('stopped') ? '' : '3/40'),
    });
    const sync = watch('mailbox', async () => ok('read'));

    expect(await sync(1)).toStrictEqual(
      err({
        step: 'time',
        cause: 'throttled',
        message:
          'its time in this run was over, at 3/40, so this source stopped here. What is saved stays, and the next run goes on from there. If it stops here again, run the update in a terminal or give it a longer --time-limit (0 is no limit)',
      })
    );
    expect(await sync(1)).toStrictEqual(err({ step: 'time', cause: 'throttled', message: 'the time of this run was over before this source began. The next run goes on' }));
    expect(started).toStrictEqual(['mailbox', 'left 5', 'stopped']);
  });
});

describe('a source that was still at its list when its time was over', () => {
  const stoppedAt = async (kind: 'site' | 'mailbox'): Promise<unknown> => {
    let left = 5;
    const watch = createWatchSources({
      waits: {
        source: async () => {
          left = 0;
          return undefined;
        },
      },
      states: { during: async (work) => ({ done: await work(), saved: ok(undefined) }) },
      started: () => undefined,
      stopped: () => undefined,
      time: { leftFor: () => left },
    });
    const ran = await watch(kind, async () => ok('read'))(1);
    return ran.ok || ran.error.message;
  };

  it('says that the list starts again, and what a person can do', async () => {
    expect(await stoppedAt('site')).toBe(
      'its time in this run was over, so this source stopped here. What is saved stays. A list that was not read to its end starts again in the next run. If it stops here again, run the update in a terminal or give it a longer --time-limit (0 is no limit)'
    );
    expect(await stoppedAt('mailbox')).toContain('the next run goes on from there');
  });
});

describe('a wired update with a limit', () => {
  // Each look at the clock is in the minute that the test says.
  const update = async (minute: { now: number }, limit: number): Promise<{ readonly shown: string; readonly pending: number; readonly ok: boolean }> => {
    const files = createFilesFake({
      directories: { kb: ['Mailbox', 'Calendar'] },
      texts: {
        'kb/Mailbox/.sync-state.json': serializeMailboxState({ ...emptyMailboxState(), pending: ['t1', 't2'], titles: { t1: 'One', t2: 'Two' } }),
        'kb/Calendar/.sync-state.json': serializeCalendarState(emptyCalendarState()),
      },
    });
    const prompt = createPromptFake();
    const config = readConfig({ env: {}, interactive: false, timezone: '', machineTimezone: 'UTC', timeLimitMinutes: limit });
    const { runSync } = buildDeps(config, {
      files,
      prompt,
      logger: createLoggerFake(),
      clock: createClockFake(),
      runClock: () => minute.now * 60_000,
      mail: createMailReaderFake(),
      group: createGroupReaderFake(),
      calendar: createCalendarReaderFake(),
      api: { graph: {}, fs: {}, commands: {} },
    });
    const ran = await runSync({ command: 'update', driveIds: [], maxBytes: 1000, concurrency: 1, dryRun: false });
    const { pending } = JSON.parse(files.written.get('kb/Mailbox/.sync-state.json') ?? '{}') as { readonly pending: ReadonlyArray<string> };
    return { shown: prompt.shown.join('\n'), pending: pending.length, ok: ran.ok };
  };

  it('reads the calendar also when mail used up its half, and names what waits', async () => {
    const ran = await update({ now: 12 }, 24);

    expect(ran.ok).toBe(true);
    // One conversation is taken up in each run, also then.
    expect(ran.pending).toBe(1);
    expect(ran.shown).toContain('start: 2026-07-23T14:00:00Z calendar');
    expect(ran.shown).toContain('Calendar: 0 converted');
  });

  it('ends by itself when its time is over, and names each source that it did not begin', async () => {
    const ran = await update({ now: 24 }, 24);

    expect(ran.ok).toBe(true);
    expect(ran.shown.match(/the time of this run was over before this source began/g)).toHaveLength(2);
    expect(ran.shown).not.toContain('start:');
  });
});
