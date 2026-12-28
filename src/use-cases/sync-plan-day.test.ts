import { describe, expect, it } from 'bun:test';
import type { Change } from '../domain/change-row.ts';
import type { Plan, PlanTask, TaskDetails } from '../domain/planner.ts';
import { err, ok } from '../domain/result.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { killedAfter } from '../test-helpers/killed-files.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPlanReaderFake } from '../test-helpers/plan-reader-fake.ts';
import type { PlanReaderSeed } from '../test-helpers/plan-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import type { PlanReader } from './ports/plan-reader.ts';
import { createSyncPlan } from './sync-plan.ts';
import type { SyncPlanDeps } from './sync-plan.ts';
import type { SourceRun } from './sync-site.ts';

// The details of a card cost one call each. They are read when the card changed, and one time in each day of the person.

const PLAN: Plan = { id: 'plan-1', title: 'Offsite', groupId: 'group-1' };
const STATE = 'kb/Planner/Offsite/.sync-state.json';
const noteOf = (id: string): string => `kb/Planner/Offsite/To do/Card ${id}.md`;

const card = (id: string, over: Partial<PlanTask> = {}): PlanTask => ({
  ...{ id, title: `Card ${id}`, bucketId: 'b', orderHint: id, percentComplete: 0, priority: 5, start: '', due: '', completed: '', created: '', assigneeIds: [], labels: [] },
  ...{ createdBy: 'Jane Doe', etag: `W/"${id}-1"`, shows: { hasDescription: true, checklist: 2, open: 2, references: 0 } },
  ...over,
});
const detailsOf = (text: string): TaskDetails => ({ description: text, checklist: [], references: [], etag: `W/"${text}"` });

type World = {
  readonly at: string;
  readonly cards: ReadonlyArray<PlanTask>;
  readonly texts?: Readonly<Record<string, string>>;
  readonly plan?: Plan;
  readonly seed?: PlanReaderSeed;
  readonly deps?: Partial<SyncPlanDeps>;
  readonly dryRun?: boolean;
  readonly formerTitle?: string;
  readonly reader?: Partial<PlanReader>;
};
type Ran = { readonly run: SourceRun; readonly asked: ReadonlyArray<string>; readonly rows: ReadonlyArray<Change> };

const sync = async (files: FilesFake, { at, cards, texts = {}, plan = PLAN, seed = {}, deps = {}, dryRun = false, formerTitle, reader: over = {} }: World): Promise<Ran> => {
  const rows: Change[] = [];
  const reader = createPlanReaderFake({
    buckets: { [plan.id]: [{ id: 'b', name: 'To do', orderHint: '1' }] },
    tasks: { [plan.id]: cards },
    details: Object.fromEntries(cards.map(({ id }) => [id, detailsOf(texts[id] ?? `text ${id}`)])),
    ...seed,
  });
  const done = await createSyncPlan({
    ...{ reader: { ...reader, ...over }, files, clock: createClockFake(at), logger: createLoggerFake(), progress: createProgressFake(), kbRoot: 'kb' },
    ...deps,
  })({
    ...{ plan, dryRun, concurrency: 4, formerTitle },
    recordChanges: async (changes) => {
      rows.push(...changes);
      return ok(undefined);
    },
  });
  if (!done.ok) throw new Error(done.error.message);
  return { run: done.value, asked: reader.calls.filter((call) => /^(?:details|name):/.test(call)), rows };
};

const MORNING = '2026-09-12T06:00:00Z';
const LATER = '2026-09-12T14:00:00Z';
const NEXT_DAY = '2026-09-13T06:00:00Z';

const copyWith = async (cards: ReadonlyArray<PlanTask>, seed: PlanReaderSeed = {}): Promise<FilesFake> => {
  const files = createFilesFake();
  await sync(files, { at: MORNING, cards, seed });
  return files;
};

// The disk refuses the note of one card, as Windows does while Word holds it open.
const openInWord = (files: FilesFake, id: string): SyncPlanDeps['files'] => ({
  ...files,
  writeText: async (path, text) => (path === noteOf(id) ? err({ kind: 'write-failed', path, message: 'open in Word' }) : files.writeText(path, text)),
});

describe('the details of a Planner card', () => {
  it('are not read again on the same day when nothing on the card changed, and nothing is written but the state', async () => {
    const files = await copyWith([card('a'), card('b')]);
    const before = files.writeLog.length;

    const { asked, run, rows } = await sync(files, { at: LATER, cards: [card('a'), card('b')] });

    expect([asked, rows, run.dayReads]).toEqual([[], [], undefined]);
    expect(new Set(files.writeLog.slice(before))).toEqual(new Set([STATE]));
  });

  it.each([
    ['its version', { etag: 'W/"a-2"' }],
    ['that it has a description', { shows: { hasDescription: false, checklist: 2, open: 2, references: 0 } }],
    ['the number of its checklist items', { shows: { hasDescription: true, checklist: 3, open: 2, references: 0 } }],
    ['the number of those that are open', { shows: { hasDescription: true, checklist: 2, open: 1, references: 0 } }],
    ['the number of its links', { shows: { hasDescription: true, checklist: 2, open: 2, references: 1 } }],
    ['a day, since the zone of the copy changed', { due: '2026-09-30' }],
  ] satisfies ReadonlyArray<readonly [string, Partial<PlanTask>]>)('are read at once when the card shows another %s', async (_, over) => {
    const files = await copyWith([card('a'), card('b')]);
    const texts = { a: 'a new text' };

    const { asked, rows } = await sync(files, { at: LATER, cards: [card('a', over), card('b')], texts });

    expect(asked).toEqual(['details:a']);
    expect(rows.map(({ key, kind }) => [key, kind])).toEqual([['a', 'updated']]);
    expect(files.written.get(noteOf('a'))).toContain('a new text');
    expect((await sync(files, { at: LATER, cards: [card('a', over), card('b')], texts })).asked).toStrictEqual([]);
  });

  it('are read one time on the next day, which finds a text that no card told of and counts it', async () => {
    const files = await copyWith([card('a'), card('b')]);
    const world = { cards: [card('a'), card('b')], texts: { a: 'a new text' } };

    const sameDay = await sync(files, { ...world, at: LATER });
    const nextDay = await sync(files, { ...world, at: NEXT_DAY });
    const again = await sync(files, { ...world, at: '2026-09-13T14:00:00Z' });

    expect(sameDay.rows).toStrictEqual([]);
    expect(nextDay.asked).toEqual(['details:a', 'details:b']);
    expect(nextDay.rows.map(({ key, what }) => [key, what])).toEqual([['a', ['content']]]);
    expect(nextDay.run.dayReads).toEqual({ read: 2, untold: 1 });
    expect([again.asked, again.run.dayReads]).toEqual([[], undefined]);
  });

  it('are not counted for a card that changed, since that one was read for the change', async () => {
    const seed: PlanReaderSeed = { labelNames: { [PLAN.id]: new Map([['category1', 'Urgent']]) } };
    const cards = [card('a'), card('b', { labels: ['category1'] }), card('c')];
    const files = await copyWith(cards, seed);
    const renamed: PlanReaderSeed = { labelNames: { [PLAN.id]: new Map([['category1', 'Now']]) } };
    const texts = { a: 'new a', b: 'new b', c: 'new c' };
    const { run } = await sync(files, { at: NEXT_DAY, cards: [card('a', { etag: 'W/"a-2"' }), ...cards.slice(1)], texts, seed: renamed });
    expect(run.dayReads).toEqual({ read: 1, untold: 1 });
  });

  it('do not count as a new text when only the names of the labels are not known on that day', async () => {
    const cards = [card('a', { labels: ['category1'] })];
    const files = await copyWith(cards, { labelNames: { [PLAN.id]: new Map([['category1', 'Urgent']]) } });
    const state = JSON.parse(files.written.get(STATE) ?? '{}') as { readonly names: object };
    files.written.set(STATE, JSON.stringify({ ...state, names: { people: {} } }));
    const { run, rows } = await sync(files, { at: NEXT_DAY, cards, seed: { failLabelNames: { kind: 'throttled', message: 'busy' } } });
    expect([run.dayReads, rows]).toEqual([{ read: 1, untold: 0 }, []]);
  });

  it('do not count as a new text when only their version changed', async () => {
    const files = await copyWith([card('a')]);
    const { run } = await sync(files, { at: NEXT_DAY, cards: [card('a')], seed: { details: { a: { ...detailsOf('text a'), etag: 'W/"other"' } } } });
    expect(run.dayReads).toEqual({ read: 1, untold: 0 });
  });

  it('are read by the day of the person, not by the one of UTC', async () => {
    const files = createFilesFake();
    const deps = { timezone: 'Asia/Shanghai' };
    await sync(files, { at: '2026-09-12T15:00:00Z', cards: [card('a')], deps });
    const midnightPassed = await sync(files, { at: '2026-09-12T16:30:00Z', cards: [card('a')], deps });
    const sameDay = await sync(files, { at: '2026-09-13T01:00:00Z', cards: [card('a')], deps });
    expect([midnightPassed.asked, sameDay.asked]).toEqual([['details:a'], []]);
  });

  it('count for the day on which the run began, when it goes on after midnight', async () => {
    const files = createFilesFake();
    const moments = ['2026-09-12T23:59:00Z'];
    const clock = { ...createClockFake(MORNING), nowIso: () => moments.shift() ?? '2026-09-13T00:05:00Z' };
    await sync(files, { at: MORNING, cards: [card('a')], deps: { clock } });
    expect((await sync(files, { at: '2026-09-13T08:00:00Z', cards: [card('a')] })).asked).toEqual(['details:a']);
  });

  it('are asked for again by the next run when Microsoft refused them, and the others are not', async () => {
    const files = await copyWith([card('a'), card('b')]);
    const cards = [card('a'), card('b')];

    const refused = await sync(files, { at: NEXT_DAY, cards, seed: { failDetailsOf: ['a'] } });
    const next = await sync(files, { at: '2026-09-13T08:00:00Z', cards, texts: { a: 'a new text' } });

    expect(refused.run.summary.failed).toBe(1);
    expect(next.asked).toEqual(['details:a']);
    expect(files.written.get(noteOf('a'))).toContain('a new text');
    expect((await sync(files, { at: '2026-09-13T10:00:00Z', cards })).asked).toStrictEqual([]);
  });

  it('are read for a note that has to be written anew: its label or its bucket has another name', async () => {
    const cards = [card('a', { labels: ['category1'] }), card('b')];
    const labelled = (name: string): PlanReaderSeed => ({ labelNames: { [PLAN.id]: new Map([['category1', name]]) } });
    const files = await copyWith(cards, labelled('Urgent'));

    const label = await sync(files, { at: LATER, cards, seed: labelled('Now') });
    expect(label.asked).toEqual(['details:a']);
    expect(files.written.get(noteOf('a'))).toContain('  - Now\n');

    const seed = { ...labelled('Now'), buckets: { [PLAN.id]: [{ id: 'b', name: 'Next', orderHint: '1' }] } };
    const bucket = await sync(files, { at: LATER, cards, seed });
    expect(bucket.asked).toEqual(['details:a', 'details:b']);
    expect(files.written.has('kb/Planner/Offsite/Next/Card a.md')).toBe(true);
  });

  it('are left as they are while nobody knows the names of the labels', async () => {
    const cards = [card('a', { labels: ['category1'] })];
    const failing: PlanReaderSeed = { failLabelNames: { kind: 'throttled', message: 'busy' } };
    const files = await copyWith(cards, failing);
    expect((await sync(files, { at: LATER, cards, seed: failing })).asked).toStrictEqual([]);
    expect((await sync(files, { at: LATER, cards, seed: { labelNames: { [PLAN.id]: new Map([['category1', 'Urgent']]) } } })).asked).toEqual(['details:a']);
    expect(files.written.get(noteOf('a'))).toContain('  - Urgent\n');
  });

  it('are read for each note with a wrong day, also when the run that puts them right is killed', async () => {
    const cards = Array.from({ length: 9 }, (_, at) => card(String(at), { due: '2026-09-30' }));
    const files = await copyWith(cards);
    const state = JSON.parse(files.written.get(STATE) ?? '{}') as { readonly tasks: Record<string, { readonly marks: object }> };
    const wrong = Object.entries(state.tasks).map(([id, task]) => [id, { ...task, seen: undefined, marks: { ...task.marks, due: '2026-09-29' } }]);
    files.written.set(STATE, JSON.stringify({ ...state, tasks: Object.fromEntries(wrong) }));
    for (const { id } of cards) files.written.set(noteOf(id), 'a wrong day');

    const killed = killedAfter(files, 5);
    await sync(files, { at: LATER, cards, deps: { files: killed.files } }).catch(() => 'killed');
    await sync(files, { at: LATER, cards });

    expect(cards.filter(({ id }) => files.written.get(noteOf(id)) === 'a wrong day')).toStrictEqual([]);
  });

  it('count one time for a note that the disk refuses, which costs no call any more once it is out of tries, until the next day', async () => {
    const files = await copyWith([card('a'), card('b')]);
    const world = { cards: [card('a'), card('b')], texts: { a: 'a new text' } };
    const runs: Ran[] = [];
    for (const hour of ['06', '08', '10', '12', '14']) runs.push(await sync(files, { ...world, at: `2026-09-13T${hour}:00:00Z`, deps: { files: openInWord(files, 'a') } }));

    expect(runs.map(({ run }) => run.dayReads)).toEqual([{ read: 2, untold: 1 }, undefined, undefined, undefined, undefined]);
    expect(runs.map(({ asked }) => asked)).toEqual([['details:a', 'details:b'], ['details:a'], ['details:a'], [], []]);

    const nextDay = await sync(files, { ...world, at: '2026-09-14T06:00:00Z' });
    expect([...nextDay.asked].toSorted((left, right) => left.localeCompare(right))).toEqual(['details:a', 'details:b']);
    expect(nextDay.run.dayReads).toEqual({ read: 1, untold: 0 });
    expect(files.written.get(noteOf('a'))).toContain('a new text');
  });

  it('count again for a refused note when its text changed one more time', async () => {
    const files = await copyWith([card('a')]);
    await sync(files, { at: NEXT_DAY, cards: [card('a')], texts: { a: 'a new text' }, deps: { files: openInWord(files, 'a') } });
    const { run } = await sync(files, { at: '2026-09-13T08:00:00Z', cards: [card('a')], texts: { a: 'a third text' } });
    expect(run.dayReads).toEqual({ read: 1, untold: 1 });
    expect(files.written.get(noteOf('a'))).toContain('a third text');
  });

  it('are counted by a dry run as before, which keeps nothing', async () => {
    const files = await copyWith([card('a'), card('b')]);
    const before = files.written.get(STATE);
    const { run } = await sync(files, { at: NEXT_DAY, cards: [card('a', { etag: 'W/"a-2"' }), card('b')], dryRun: true });
    expect(run.summary.queued).toBe(1);
    expect(files.written.get(STATE)).toBe(before ?? '');
  });
});

describe('the first update after the upgrade', () => {
  it('reads each card one time, writes no note, gives no row, and does not count the cards', async () => {
    const cards = [card('a'), card('b')];
    const files = await copyWith(cards);
    const state = JSON.parse(files.written.get(STATE) ?? '{}') as { readonly tasks: Record<string, object>; readonly names: object };
    const old = {
      ...state,
      names: { ...state.names, asked: undefined },
      tasks: Object.fromEntries(Object.entries(state.tasks).map(([id, task]) => [id, { ...task, seen: undefined }])),
    };
    files.written.set(STATE, JSON.stringify(old));
    const before = files.writeLog.length;

    const first = await sync(files, { at: LATER, cards });
    const second = await sync(files, { at: LATER, cards });

    expect([first.asked, first.rows, first.run.dayReads]).toEqual([['details:a', 'details:b'], [], undefined]);
    expect(new Set(files.writeLog.slice(before))).toEqual(new Set([STATE]));
    expect(second.asked).toStrictEqual([]);
  });
});

describe('a daily read of many cards that was killed', () => {
  const many = Array.from({ length: 250 }, (_, at) => card(String(at).padStart(3, '0')));

  it('goes on from the last save, and forgets no text that it had found', async () => {
    const files = await copyWith(many);
    const texts = { '005': 'a new text', '150': 'another one' };
    const killed = killedAfter(files, 1);
    expect(await sync(files, { at: NEXT_DAY, cards: many, texts, deps: { files: killed.files } }).catch(() => 'killed')).toBe('killed');

    const { asked, rows } = await sync(files, { at: NEXT_DAY, cards: many, texts });

    expect(asked).toHaveLength(151);
    expect(asked[0]).toBe('details:005');
    expect(rows.map(({ key }) => key)).toEqual(['005', '150']);
  });

  it('leaves no state behind when it was the first one, and a save that is refused does not stop it', async () => {
    const files = createFilesFake();
    const reader: Partial<PlanReader> = {
      details: async (id) => {
        if (id === '240') throw new Error('killed');
        return ok(detailsOf(`text ${id}`));
      },
    };
    expect(await sync(files, { at: MORNING, cards: many, reader }).catch(() => 'killed')).toBe('killed');
    expect(files.written.has(STATE)).toBe(false);

    const whole = await copyWith(many);
    const logger = createLoggerFake();
    let refusals = 2;
    const refusing = {
      ...whole,
      writeText: async (path: string, text: string) => {
        refusals -= 1;
        return refusals >= 0 ? err({ kind: 'write-failed', path, message: 'full' } as const) : whole.writeText(path, text);
      },
    };
    const { asked } = await sync(whole, { at: NEXT_DAY, cards: many, deps: { files: refusing, logger } });
    expect(asked).toHaveLength(250);
    expect(logger.calls.filter(({ event }) => event === 'plan-reads.unsaved').map(({ meta }) => meta)).toEqual([
      { plan: PLAN.id, cause: 'write-failed' },
      { plan: PLAN.id, cause: 'write-failed' },
    ]);
    expect((await sync(whole, { at: NEXT_DAY, cards: many })).asked).toStrictEqual([]);
  });

  it('is saved on the way only by a run that writes, and only between two parts', async () => {
    const files = await copyWith(many);
    const from = files.writeLog.length;
    await sync(files, { at: NEXT_DAY, cards: many, dryRun: true });
    expect(files.writeLog.slice(from)).toStrictEqual([]);
    const two = many.slice(0, 200);
    const small = await copyWith(two);
    const before = small.writeLog.length;
    await sync(small, { at: LATER, cards: two });
    const inBetween = small.writeLog.length;
    await sync(small, { at: NEXT_DAY, cards: two });
    expect(small.writeLog.length - inBetween).toBe(inBetween - before + 1);
  });

  it('writes nothing on the way into the folder of a new title', async () => {
    const files = await copyWith(many);
    const renamed = { ...PLAN, title: 'Away day' };
    const killed = killedAfter(files, 1);
    await sync(files, { at: NEXT_DAY, cards: many, plan: renamed, formerTitle: 'Offsite', deps: { files: killed.files } }).catch(() => 'killed');
    expect([...files.written.keys()].filter((path) => path.startsWith('kb/Planner/Away day/') && path.endsWith('.json'))).toStrictEqual([]);
  });
});

describe('the names of the people on the cards', () => {
  const cards = [card('a', { assigneeIds: ['sam', 'ann'] })];
  const names = { sam: 'Sam Lee', ann: 'Ann Poe', bea: 'Bea Ray' };

  it('are asked for one time a day, and a new person at once', async () => {
    const files = await copyWith(cards, { names });
    const more = [...cards, card('b', { assigneeIds: ['bea'] })];
    expect((await sync(files, { at: LATER, cards: more, seed: { names } })).asked).toEqual(['details:b', 'name:bea']);
    expect(files.written.get('kb/Planner/Offsite/_board.md')).toContain('Sam Lee, Ann Poe');
    expect((await sync(files, { at: NEXT_DAY, cards: more, seed: { names } })).asked.filter((call) => call.startsWith('name:'))).toEqual(['name:sam', 'name:ann', 'name:bea']);
  });

  it('are asked for one time for all plans of a run', async () => {
    const reader = createPlanReaderFake({ names, tasks: { p1: cards, p2: cards } });
    const files = createFilesFake();
    const syncPlan = createSyncPlan({ reader, files, clock: createClockFake(MORNING), logger: createLoggerFake(), progress: createProgressFake(), kbRoot: 'kb' });
    for (const id of ['p1', 'p2']) await syncPlan({ plan: { ...PLAN, id, title: id }, dryRun: false, concurrency: 1 });
    expect(reader.calls.filter((call) => call.startsWith('name:'))).toEqual(['name:sam', 'name:ann']);
    expect(files.written.get('kb/Planner/p2/_board.md')).toContain('Sam Lee, Ann Poe');
  });

  it('are asked for again by the next plan and the next run when Microsoft was busy, and the name of before stays', async () => {
    const reader = createPlanReaderFake({ names, tasks: { p1: cards, p2: cards } });
    const files = createFilesFake();
    const asked: string[] = [];
    const syncAll = async (at: string, busy: boolean): Promise<void> => {
      const userName: PlanReader['userName'] = async (id) => {
        asked.push(id);
        return busy && id === 'sam' ? err({ kind: 'throttled', message: 'busy' }) : reader.userName(id);
      };
      const syncPlan = createSyncPlan({
        reader: { ...reader, userName },
        files,
        clock: createClockFake(at),
        logger: createLoggerFake(),
        progress: createProgressFake(),
        kbRoot: 'kb',
      });
      for (const id of ['p1', 'p2']) await syncPlan({ plan: { ...PLAN, id, title: id }, dryRun: false, concurrency: 1 });
    };
    await syncAll(MORNING, false);
    await syncAll(NEXT_DAY, true);
    expect(asked).toEqual(['sam', 'ann', 'sam', 'ann', 'sam']);
    expect(files.written.get('kb/Planner/p2/_board.md')).toContain('Sam Lee, Ann Poe');
    asked.length = 0;
    await syncAll('2026-09-13T08:00:00Z', false);
    expect(asked).toEqual(['sam']);
  });

  it('are asked for one time for all plans also when the answer is that there is no such person', async () => {
    const reader = createPlanReaderFake({ tasks: { p1: cards, p2: cards } });
    const files = createFilesFake();
    const syncPlan = createSyncPlan({ reader, files, clock: createClockFake(MORNING), logger: createLoggerFake(), progress: createProgressFake(), kbRoot: 'kb' });
    for (const id of ['p1', 'p2']) await syncPlan({ plan: { ...PLAN, id, title: id }, dryRun: false, concurrency: 1 });
    expect(reader.calls.filter((call) => call.startsWith('name:'))).toEqual(['name:sam', 'name:ann']);
  });

  it('come with one read of the details on a day that reads them anyway', async () => {
    const files = createFilesFake();
    const busy: PlanReader['userName'] = async () => err({ kind: 'throttled', message: 'busy' });
    await sync(files, { at: MORNING, cards, reader: { userName: busy } });
    const { asked } = await sync(files, { at: NEXT_DAY, cards, seed: { names } });
    expect(asked).toEqual(['details:a', 'name:sam', 'name:ann']);
    expect(files.written.get(noteOf('a'))).toContain('  - Sam Lee\n');
  });

  it('are asked for one time a day also for a person that Microsoft no longer has', async () => {
    const files = await copyWith(cards, { names: { ann: 'Ann Poe' } });
    expect((await sync(files, { at: LATER, cards, seed: { names: { ann: 'Ann Poe' } } })).asked).toStrictEqual([]);
    expect(files.written.get('kb/Planner/Offsite/_board.md')).toContain('sam, Ann Poe');
  });

  it('come on a card that shows an id, with the details that this takes', async () => {
    const files = createFilesFake();
    const busy: PlanReader['userName'] = async () => err({ kind: 'throttled', message: 'busy' });
    await sync(files, { at: MORNING, cards, reader: { userName: busy } });
    const { asked } = await sync(files, { at: LATER, cards, seed: { names } });
    expect(asked).toEqual(['name:sam', 'name:ann', 'details:a']);
    expect(files.written.get(noteOf('a'))).toContain('  - Sam Lee\n');
  });
});
