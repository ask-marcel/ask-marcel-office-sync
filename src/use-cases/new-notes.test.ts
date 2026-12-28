import { describe, expect, it } from 'bun:test';
import { contentCode } from '../domain/note-texts.ts';
import type { Content } from '../domain/note-texts.ts';
import { movedAsideLine } from '../domain/moved-aside.ts';
import { newNoteLine } from '../domain/new-notes.ts';
import type { Result } from '../domain/result.ts';
import { err, ok } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import type { LoggerFake } from '../test-helpers/logger-fake.ts';
import { createNewNotes } from './new-notes.ts';
import type { NewNotesDeps } from './new-notes.ts';
import type { Files } from './ports/files.ts';
import type { StepError } from './ports/step-error.ts';
import type { SourceRun } from './sync-site.ts';

const LIST = 'kb/.new-notes.jsonl';
const STATE = 'kb/People/.sync-state.json';
const OLD = 'kb/People/Old.md';
const TODAY = '2026-09-10';
const EMPTY = { converted: 0, moved: 0, archived: 0, skipped: 0, failed: 0, queued: 0 };
const WHOLE: SourceRun = { id: 'people', kind: 'people', source: 'People', summary: EMPTY, notes: { skipped: [], failed: [], givenUp: [], archived: [] }, isComplete: true };
const lineOf = (path: string, content: Content, source = 'people'): string => newNoteLine({ path, code: contentCode(content), day: TODAY, source });
const LINE = lineOf('People/Old.md', 'old');
const OTHERS = lineOf('Mailbox/a.md', 'old', 'mailbox') + lineOf('Mailbox/b.md', 'old', 'mailbox');
const UNSAVED: LoggerFake['calls'] = [{ level: 'warn', event: 'new-notes.unsaved', meta: { cause: 'write-failed' } }];

const STOPPED = err({ step: 'listPeople', cause: 'transient', message: 'busy' });

type World = {
  readonly disk?: FilesFake;
  readonly run?: Partial<SourceRun>;
  readonly record?: string;
  readonly deps?: Partial<NewNotesDeps>;
  readonly layer?: Partial<Files>;
  readonly refused?: (files: Files) => Promise<unknown>;
  readonly dryRun?: boolean;
  // The source ends with an error, after it saved its record.
  readonly isStopped?: boolean;
};

type Done = {
  readonly disk: FilesFake;
  readonly log: ReadonlyArray<string>;
  readonly own: ReadonlyArray<string>;
  readonly done: Result<SourceRun, StepError>;
  readonly warned: LoggerFake['calls'];
};

// One source that does this work with the files and then saves its record.
const run = async (
  work: (files: Files) => Promise<unknown>,
  { disk = createFilesFake(), run: result = {}, record = '{}', deps = {}, layer = {}, refused, dryRun = false, isStopped = false }: World = {}
): Promise<Done> => {
  const log: string[] = [];
  const own: string[] = [];
  const logger = createLoggerFake();
  const logged: Files = {
    ...disk,
    writeText: async (path, text) => {
      log.push(`write ${path}`);
      return disk.writeText(path, text);
    },
  };
  const notes = createNewNotes({
    disk: logged,
    records: logged,
    append: async (path, text) => {
      await Bun.sleep(1);
      log.push(`line ${text.split('\n').length - 1}`);
      return disk.writeText(path, `${disk.written.get(path) ?? ''}${text}`);
    },
    remove: async (path) => {
      log.push(`remove ${path}`);
      disk.written.delete(path);
      return ok(undefined);
    },
    move: async (from, to) => {
      log.push(`move ${from}`);
      return disk.move(from, to);
    },
    setAside: async (paths) => ({ moved: paths.map((from) => ({ from, to: `kb/_archive/${from}` })), failed: [] }),
    canHoldWords: () => false,
    isOwn: async (path) => {
      own.push(path);
    },
    today: () => TODAY,
    logger,
    kbRoot: 'kb',
    ...deps,
  });
  const files = notes.over(notes.under(logged));
  const done = await notes.after({ kind: 'people' }, async () => {
    await work(files);
    // What the disk refuses, under the same look.
    await refused?.(notes.over({ ...logged, ...layer }));
    await files.writeText(STATE, record);
    return isStopped ? STOPPED : ok({ ...WHOLE, ...result });
  })({ dryRun });
  return { disk, log, own, done, warned: logger.calls };
};

const nothing = async (): Promise<void> => undefined;
const withOld = (list = LINE): FilesFake => createFilesFake({ texts: { [OLD]: 'old', [LIST]: list } });
const remarkOf = ({ done }: Done): string | undefined => (done.ok ? done.value.remark : undefined);

describe('a new note', () => {
  it('is written after its line is on the disk, and the list goes at the end', async () => {
    const { log, disk } = await run(async (files) => files.writeText('kb/People/Ben.md', 'Ben'));
    expect(log).toEqual(['line 1', 'write kb/People/Ben.md', `write ${STATE}`, `remove ${LIST}`]);
    expect(disk.written.has(LIST)).toBe(false);
  });

  it('has its line with those that wait at the same time', async () => {
    const { log } = await run(async (files) => Promise.all(['a', 'b', 'c'].map(async (name) => files.writeText(`kb/People/${name}.md`, name))));
    expect(log.filter((step) => step.startsWith('line'))).toEqual(['line 3']);
  });

  it('has a line for its bytes too', async () => {
    const { log } = await run(async (files) => files.writeBytes('kb/Mailbox/a/_attachments/b.docx', new Uint8Array([1])));
    expect(log).toContain('line 1');
  });

  it('has none when it was there, when it is a page of the tool, or when it holds words of a person', async () => {
    const work = async (files: Files): Promise<void> => {
      await files.writeText(OLD, 'older');
      await files.writeText('kb/People/_index.md', 'pages');
      await files.writeText('kb/People/Words.md', 'mine');
    };
    const disk = createFilesFake({ texts: { [OLD]: 'old' } });
    const { log } = await run(work, { disk, deps: { canHoldWords: (path) => path.endsWith('Words.md') } });
    expect(log.filter((step) => step.startsWith('line'))).toStrictEqual([]);
  });

  it('has a second line when the same run writes it again, so that the last text is known', async () => {
    const texts: string[] = [];
    await run(
      async (files) => {
        await files.writeText('kb/People/Ben.md', 'one');
        await files.writeText('kb/People/Ben.md', 'two');
      },
      { deps: { append: async (_, text) => (texts.push(text), ok(undefined)) } }
    );
    expect(texts.map((text) => text.includes(contentCode('two')))).toEqual([false, true]);
  });

  it('is written also when the disk refuses the line', async () => {
    const { disk, warned } = await run(async (files) => files.writeText('kb/People/Ben.md', 'Ben'), {
      deps: { append: async (path) => err({ kind: 'write-failed', path, message: 'full' }) },
    });
    expect(disk.written.get('kb/People/Ben.md')).toBe('Ben');
    expect(warned).toEqual(UNSAVED);
  });

  it('has no line outside of the run of a source, as with a get', async () => {
    const disk = createFilesFake();
    const files = createNewNotes({
      ...{ disk, records: disk, remove: async () => ok(undefined), move: disk.move, setAside: async () => ({ moved: [], failed: [] }), canHoldWords: () => false },
      ...{ append: disk.writeText, isOwn: nothing, today: () => TODAY, logger: createLoggerFake(), kbRoot: 'kb' },
    });
    await files.over(files.under(disk)).writeText('kb/People/Ben.md', 'Ben');
    expect([...disk.written.keys()]).toEqual(['kb/People/Ben.md']);
  });
});

describe('a source with no line', () => {
  it('ends as it did, and the list is not touched', async () => {
    const { done, log } = await run(nothing);
    expect(done).toEqual(ok(WHOLE));
    expect(log).toEqual([`write ${STATE}`]);
  });

  it('ends as it did when the line is of another source, which waits with all its lines', async () => {
    const disk = createFilesFake({ texts: { [LIST]: OTHERS, 'kb/Mailbox/a.md': 'old', 'kb/Mailbox/b.md': 'old' } });
    const { done, log } = await run(nothing, { disk });
    expect(done).toEqual(ok(WHOLE));
    expect(disk.written.get(LIST)).toBe(OTHERS);
    expect(log).toEqual([`write ${STATE}`]);
  });
});

describe('a line of an earlier run', () => {
  it('goes, and those of the other sources stay as they are', async () => {
    const { disk } = await run(nothing, { disk: withOld(LINE + OTHERS) });
    expect(disk.written.get(LIST)).toBe(OTHERS);
  });

  it('is judged in each of the folders whose record the source saved', async () => {
    const disk = withOld(LINE + lineOf('Planner/Move/Book.md', 'old'));
    disk.written.set('kb/Planner/Move/Book.md', 'old');
    const done = await run(async (files) => files.writeText('kb/Planner/Move/.sync-state.json', '{}'), { disk });
    expect(remarkOf(done)).toContain('2 files that');
  });

  it('is judged when its source has another folder now, and waits when the record of the old one cannot be read', async () => {
    const line = lineOf('Planner/Move/Book.md', 'old');
    const refused: NewNotesDeps['records'] = {
      readText: async (path) => (path.startsWith('kb/Planner/') ? err({ kind: 'read-failed', path, message: 'busy' }) : ok('{}')),
    };
    const worlds: ReadonlyArray<readonly [Partial<NewNotesDeps>, string | undefined]> = [
      [{}, 'kb/Planner/Move/Book.md'],
      [{ records: refused }, undefined],
    ];
    for (const [deps, moved] of worlds) {
      const disk = createFilesFake({ texts: { [LIST]: line, 'kb/Planner/Move/Book.md': 'old' } });
      const done = await run(nothing, { disk, deps });
      expect(remarkOf(done)?.includes(`Moved to kb/_archive/: ${moved}.`) ?? false).toBe(moved !== undefined);
      expect(disk.written.get(LIST)).toBe(moved === undefined ? line : undefined);
    }
  });

  it('is left to the source that has its place now, by its record or by a line', async () => {
    const line = lineOf('Planner/Move/Book.md', 'old');
    const theirs = lineOf('Planner/Move/Book.md', 'theirs', 'plan:p2');
    const place = { 'kb/Planner/Move/Book.md': 'old' };
    const worlds = [
      { texts: { ...place, [LIST]: line, 'kb/Planner/Move/.sync-state.json': '{"file":"Book.md"}' }, left: undefined },
      { texts: { ...place, [LIST]: line + theirs }, left: theirs },
    ];
    for (const { texts, left } of worlds) {
      const disk = createFilesFake({ texts });
      expect(remarkOf(await run(nothing, { disk }))).toBeUndefined();
      expect(disk.written.get(LIST)).toBe(left);
    }
  });

  it('waits for a source that saved no record', async () => {
    const disk = withOld();
    const notes = createNewNotes({
      ...{ disk, records: disk, remove: async () => ok(undefined), move: disk.move, setAside: async () => ({ moved: [], failed: [] }), canHoldWords: () => false },
      ...{ append: disk.writeText, isOwn: nothing, today: () => TODAY, logger: createLoggerFake(), kbRoot: 'kb' },
    });
    expect(await notes.after({ kind: 'people' }, async () => ok(WHOLE))({ dryRun: false })).toEqual(ok(WHOLE));
    expect(disk.written.get(LIST)).toBe(LINE);
  });

  it('is judged only when every line of the run is on the disk', async () => {
    const steps: string[] = [];
    const disk = withOld();
    const notes = createNewNotes({
      ...{ records: disk, remove: async () => ok(undefined), move: disk.move, setAside: async () => ({ moved: [], failed: [] }), canHoldWords: () => false },
      ...{ isOwn: nothing, today: () => TODAY, logger: createLoggerFake(), kbRoot: 'kb' },
      disk: { ...disk, readText: async (path) => (steps.push(`read ${path}`), disk.readText(path)) },
      append: async () => {
        await Bun.sleep(5);
        steps.push('line');
        return ok(undefined);
      },
    });
    // The source ends while one of its notes is on its way.
    await notes.after({ kind: 'people' }, async () => {
      void notes.under(disk).writeText('kb/People/Ben.md', 'Ben');
      await Bun.sleep(1);
      return ok(WHOLE);
    })({ dryRun: false });
    expect(steps).toEqual([`read ${LIST}`, 'line', `read ${LIST}`]);
  });

  it('tells of the bytes of a file too', async () => {
    const bytes = new Uint8Array([1, 2]);
    const disk = createFilesFake({ texts: { [LIST]: lineOf('People/a.docx', bytes) } });
    disk.binary.set('kb/People/a.docx', bytes);
    expect(remarkOf(await run(nothing, { disk }))).toContain('Moved to kb/_archive/: kb/People/a.docx.');
  });

  it('does not stand for another note with the same text', async () => {
    const disk = withOld(LINE + lineOf('People/Other.md', 'mine'));
    disk.written.set(OLD, 'mine');
    expect(remarkOf(await run(nothing, { disk }))).toContain('Still in place: kb/People/Old.md.');
  });

  it('has a second line beside it when the next run writes the note again', async () => {
    const { disk } = await run(async (files) => files.writeText(OLD, 'older'), { disk: withOld(), run: { summary: { ...EMPTY, failed: 1 } } });
    expect(disk.written.get(LIST)).toBe(LINE + lineOf('People/Old.md', 'older'));
  });

  it('counts still when the run could not write or move the file there', async () => {
    const refuse = async (path: string): ReturnType<Files['writeText']> => err({ kind: 'write-failed', path, message: 'full' });
    const works: ReadonlyArray<(files: Files) => Promise<unknown>> = [
      async (files) => files.writeText(OLD, 'x'),
      async (files) => files.writeBytes(OLD, new Uint8Array([1])),
      async (files) => files.move('kb/People/New.md', OLD),
    ];
    for (const refused of works) {
      const done = await run(nothing, { disk: withOld(), layer: { writeText: refuse, writeBytes: refuse, move: refuse }, refused });
      expect(remarkOf(done)).toContain('Moved to');
    }
  });

  it('goes when the run asked for the same bytes', async () => {
    const disk = createFilesFake({ texts: { [LIST]: lineOf('People/a.docx', 'x') } });
    const { done } = await run(async (files) => files.writeBytes('kb/People/a.docx', new Uint8Array([1])), { disk });
    expect(done).toEqual(ok(WHOLE));
  });

  it('is said when the disk does not let the list go', async () => {
    const { warned } = await run(nothing, { disk: withOld(), deps: { remove: async (path) => err({ kind: 'write-failed', path, message: 'busy' }) } });
    expect(warned).toEqual(UNSAVED);
  });

  it('sends its note to the archive, as a text of the tool', async () => {
    const done = await run(nothing, { disk: withOld() });
    expect(remarkOf(done)).toContain('Moved to kb/_archive/: kb/People/Old.md.');
    expect(done.own).toEqual([OLD]);
    expect(done.disk.written.has(LIST)).toBe(false);
  });

  it('comes after what the source said itself', async () => {
    expect(remarkOf(await run(nothing, { disk: withOld(), run: { remark: 'Two were cut.' } }))).toStartWith(
      'Two were cut.\nA run that was stopped, or a note that the disk refused, had left 1 file'
    );
  });

  it('goes when a record names its note, in any capitals, or when the note is gone', async () => {
    for (const world of [{ disk: withOld(), record: '{"file":"OLD.md"}' }, { disk: createFilesFake({ texts: { [LIST]: LINE } }) }]) {
      const done = await run(nothing, world);
      expect(remarkOf(done)).toBeUndefined();
      expect(done.disk.written.has(LIST)).toBe(false);
    }
  });

  it('goes when the run asked for the same note, also when nothing had to be written', async () => {
    const done = await run(async (files) => files.writeText(OLD, 'old'), { disk: withOld() });
    expect(remarkOf(done)).toBeUndefined();
    expect(done.disk.written.has(LIST)).toBe(false);
  });

  it('goes when the run put another file there', async () => {
    const disk = withOld();
    disk.written.set('kb/People/New.md', 'new');
    disk.written.delete(OLD);
    expect(remarkOf(await run(async (files) => files.move('kb/People/New.md', OLD), { disk }))).toBeUndefined();
  });

  const parts: ReadonlyArray<readonly [string, Partial<SourceRun>]> = [
    ['the source does not say that it was', { isComplete: undefined }],
    ['an item failed', { summary: { ...EMPTY, failed: 1 } }],
    ['an item waits', { summary: { ...EMPTY, queued: 1 } }],
    ['a refusal was named', { notes: { ...WHOLE.notes, failed: [{ path: 'a', reason: 'b' }] } }],
    ['a part of the source was refused', { refusedParts: [{ id: 'a', message: 'b' }] }],
    ['a list was refused', { unlisted: { step: 'a', cause: 'b', message: 'c' } }],
    ['an item was given up', { notes: { ...WHOLE.notes, givenUp: [{ path: 'a', reason: 'b' }] } }],
  ];
  for (const [name, part] of parts) {
    it(`waits when the source was not read completely: ${name}`, async () => {
      const done = await run(async (files) => files.writeText('kb/People/Ben.md', 'Ben'), { disk: withOld(), run: part });
      expect(remarkOf(done)).toBeUndefined();
      expect((done.disk.written.get(LIST) ?? '').split('\n')).toHaveLength(3);
    });
  }

  it('leaves the list when a record names its note, also when the source was not read completely', async () => {
    const done = await run(nothing, { disk: withOld(), record: '{"file":"Old.md"}', run: { summary: { ...EMPTY, failed: 1 } } });
    expect(done.disk.written.has(LIST)).toBe(false);
  });

  it('waits when the disk does not give the record, the note, or the move', async () => {
    const refused = async (path: string): Promise<Result<never, { readonly kind: 'read-failed'; readonly path: string; readonly message: string }>> =>
      err({ kind: 'read-failed', path, message: 'busy' });
    const disk = withOld();
    const worlds: ReadonlyArray<Partial<NewNotesDeps>> = [
      { records: { readText: refused } },
      { disk: { ...disk, readText: async (path) => (path === OLD ? refused(path) : disk.readText(path)) } },
      { setAside: async (paths) => ({ moved: [], failed: paths.map((path) => ({ path, error: { kind: 'write-failed', path, message: 'busy' } })) }) },
    ];
    for (const deps of worlds) {
      expect(remarkOf(await run(nothing, { disk, deps }))).toBeUndefined();
      expect(disk.written.get(LIST)).toBe(LINE);
    }
  });

  it('waits when the record that this run saved is not there any more', async () => {
    const disk = withOld();
    const gone: NewNotesDeps['records'] = { readText: async (path) => err({ kind: 'not-found', path, message: 'gone' }) };
    expect(remarkOf(await run(nothing, { disk, deps: { records: gone } }))).toBeUndefined();
    expect(disk.written.get(LIST)).toBe(LINE);
  });

  it('is not judged by a source that failed, or by a dry run', async () => {
    const disk = withOld();
    const notes = createNewNotes({
      ...{ disk, records: disk, remove: async () => ok(undefined), move: disk.move, setAside: async () => ({ moved: [], failed: [] }), canHoldWords: () => false },
      ...{ append: disk.writeText, isOwn: nothing, today: () => TODAY, logger: createLoggerFake(), kbRoot: 'kb' },
    });
    await notes.after({ kind: 'people' }, async () => err({ step: 'a', cause: 'b', message: 'c' }))({ dryRun: false });
    await notes.after({ kind: 'people' }, async () => {
      await notes.over({ ...disk, writeText: async () => ok(undefined) }).writeText(STATE, '{}');
      return ok(WHOLE);
    })({ dryRun: true });
    expect(disk.writeLog).toStrictEqual([]);
  });

  it('counts by any of the texts that were written down for the note', async () => {
    const other = newNoteLine({ path: 'People/Old.md', code: contentCode('other'), day: TODAY, source: 'people' });
    expect(remarkOf(await run(nothing, { disk: withOld(LINE + other) }))).toContain('1 file that');
    expect(remarkOf(await run(nothing, { disk: withOld(other) }))).toContain('Still in place: kb/People/Old.md.');
  });
});

describe('a file that a source moves under the archive', () => {
  const ASIDE = 'kb/_archive/2026-09-10/People/Old.md';
  const MOVE = movedAsideLine({ path: 'People/Old.md', aside: '_archive/2026-09-10/People/Old.md', day: TODAY, source: 'people' });
  const THEIRS = movedAsideLine({ path: 'Mailbox/a.md', aside: '_archive/2026-09-10/Mailbox/a.md', day: TODAY, source: 'mailbox' });
  const away = (list: string): FilesFake => createFilesFake({ texts: { [ASIDE]: 'old', [LIST]: list } });
  const NAMED = '{"file":"Old.md"}';
  const refuse = async (path: string): Promise<Result<never, { readonly kind: 'write-failed'; readonly path: string; readonly message: string }>> =>
    err({ kind: 'write-failed', path, message: 'busy' });

  it('has its line on the disk before it moves, and the line goes at the end', async () => {
    const steps: string[] = [];
    const disk = createFilesFake({ texts: { [OLD]: 'old' } });
    const move: Files['move'] = async (from, to) => {
      steps.push(disk.written.get(LIST) ?? '');
      return disk.move(from, to);
    };
    await run(async (files) => files.move(OLD, ASIDE), { disk: { ...disk, move } });
    expect(steps).toEqual([MOVE]);
    expect([disk.written.get(ASIDE), disk.written.has(LIST)]).toEqual(['old', false]);
  });

  it('has no line for a move to another place, or for a file that is no note', async () => {
    const disk = createFilesFake({ texts: { [OLD]: 'old', 'kb/People/_index.md': 'x' } });
    const { log } = await run(async (files) => [await files.move(OLD, 'kb/People/New.md'), await files.move('kb/People/_index.md', 'kb/_archive/a/People/_index.md')], { disk });
    expect(log.filter((one) => one.startsWith('line'))).toStrictEqual([]);
  });

  it('moves also when the line does not get to the disk, and the log says so', async () => {
    const disk = createFilesFake({ texts: { [OLD]: 'old' } });
    const { warned } = await run(async (files) => files.move(OLD, ASIDE), { disk, deps: { append: refuse } });
    expect([disk.written.has(ASIDE), warned]).toEqual([true, UNSAVED]);
  });

  it('is back in its place after a run that was stopped, also when the source is not read completely, and the screen says so', async () => {
    for (const part of [{}, { isComplete: undefined, summary: { ...EMPTY, failed: 1 } }]) {
      const disk = away(MOVE + THEIRS);
      const done = await run(nothing, { disk, record: NAMED, run: part });
      expect(remarkOf(done)).toBe('A stopped run had moved 1 file to kb/_archive/ that its source still has. Back in place: kb/People/Old.md.');
      expect([disk.written.get(OLD), disk.written.has(ASIDE), disk.written.get(LIST)]).toEqual(['old', false, THEIRS]);
    }
  });

  it('keeps each left note of its source in its place while it cannot go back itself, and no note of another source', async () => {
    const left = lineOf('People/New.md', 'new');
    for (const [move, list] of [
      [MOVE, left + MOVE],
      [THEIRS, THEIRS],
    ] as const) {
      const disk = away(left + move);
      disk.written.set('kb/People/New.md', 'new');
      const done = await run(nothing, { disk, record: NAMED, deps: { move: refuse } });
      expect([remarkOf(done) === undefined, disk.written.get(LIST)]).toEqual([move === MOVE, list]);
    }
  });

  it('is not looked for after 60 days', async () => {
    const disk = away(MOVE);
    await run(nothing, { disk, record: NAMED, deps: { today: () => '2026-11-10' } });
    expect([disk.written.has(OLD), disk.written.has(LIST)]).toEqual([false, false]);
  });
});

describe('a line of the list that is not for this run', () => {
  const AWAY = '_archive/2026-09-09/People/Ann.md';
  const NAMED = JSON.stringify({ file: 'Ann.md' });
  const moveOf = (source: string, path = 'People/Ann.md'): string => movedAsideLine({ path, aside: `_archive/2026-09-09/${path}`, day: TODAY, source });
  const listOf = (disk: FilesFake): string | undefined => disk.written.get(LIST);

  it('is one of the run itself: a file that it moved to the archive stays there, also when the record still names it', async () => {
    const disk = createFilesFake({ texts: { 'kb/People/Ann.md': 'Ann' } });
    const { log } = await run(async (files) => files.move('kb/People/Ann.md', `kb/${AWAY}`), { disk, record: NAMED });
    expect([disk.written.get('kb/People/Ann.md'), disk.written.get(`kb/${AWAY}`), listOf(disk)]).toEqual([undefined, 'Ann', undefined]);
    expect(log.filter((step) => step.startsWith('move'))).toStrictEqual([]);

    // The same file, moved by a run before that was stopped, is back.
    const stopped = createFilesFake({ texts: { [`kb/${AWAY}`]: 'Ann', [LIST]: moveOf('people') } });
    await run(nothing, { disk: stopped, record: NAMED });
    expect([stopped.written.get('kb/People/Ann.md'), listOf(stopped)]).toEqual(['Ann', undefined]);
  });

  it('is one of another source: its file stays under the archive, and its line in the list', async () => {
    const [aside, line] = ['kb/_archive/2026-09-09/Mailbox/a.md', moveOf('mailbox', 'Mailbox/a.md')];
    const disk = createFilesFake({ texts: { [aside]: 'a', 'kb/Mailbox/.sync-state.json': JSON.stringify({ file: 'a.md' }), [LIST]: line } });
    await run(nothing, { disk });
    expect([disk.written.has('kb/Mailbox/a.md'), disk.written.get(aside), listOf(disk)]).toEqual([false, 'a', line]);
  });

  it('is one of another source, and a left note of this source goes to the archive all the same', async () => {
    const done = await run(nothing, { disk: withOld(LINE + OTHERS) });
    expect([done.own, listOf(done.disk)]).toEqual([[OLD], OTHERS]);
  });

  it('is any line in a dry run, which looks at nothing', async () => {
    const done = await run(nothing, { disk: withOld(), dryRun: true });
    expect([done.own, listOf(done.disk), remarkOf(done)]).toEqual([[], LINE, undefined]);
  });

  it('is any line after a source that ended with an error: nothing goes to the archive, and nothing comes back', async () => {
    const list = LINE + moveOf('people');
    const disk = createFilesFake({ texts: { [OLD]: 'old', [`kb/${AWAY}`]: 'Ann', [LIST]: list } });
    const { done, own } = await run(nothing, { disk, record: NAMED, isStopped: true });
    expect(done).toEqual(STOPPED);
    expect([own, listOf(disk), disk.written.has('kb/People/Ann.md'), disk.written.get(`kb/${AWAY}`)]).toEqual([[], list, false, 'Ann']);
  });
});

describe('two texts that a stopped run left under the archive for one path', () => {
  it('come back with the one that no line tells of, whatever else the list says', async () => {
    const [first, second] = ['_archive/2026-09-08/People/Ann.md', '_archive/2026-09-09/People/Ann.md'];
    const moves = [first, second].map((aside) => movedAsideLine({ path: 'People/Ann.md', aside, day: TODAY, source: 'people' })).join('');
    for (const [list, back] of [
      [lineOf('People/Ben.md', 'x') + lineOf('People/Ann.md', 'second'), 'first'],
      [lineOf('People/Ben.md', 'second'), 'second'],
    ] as const) {
      const disk = createFilesFake({ texts: { [`kb/${first}`]: 'first', [`kb/${second}`]: 'second', [LIST]: list + moves } });
      await run(nothing, { disk, record: JSON.stringify({ file: 'Ann.md' }) });
      expect(disk.written.get('kb/People/Ann.md')).toBe(back);
    }
  });
});
