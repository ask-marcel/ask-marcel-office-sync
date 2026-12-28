import { describe, expect, it } from 'bun:test';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { copyOf, killedAfter } from '../test-helpers/killed-files.ts';
import { ASKED, EVERY, LEFT_OR_BACK, LIST, archivedIn, emptyDisk, linesOf, notesIn, runOn } from '../test-helpers/left-notes-world.ts';
import type { Turn } from '../test-helpers/left-notes-world.ts';
import { createPlanReaderFake } from '../test-helpers/plan-reader-fake.ts';
import { withFolders } from '../test-helpers/whole-copy-world.ts';

const FIRST: Turn = { day: '2026-09-10' };
const CHANGED: Turn = { day: '2026-09-12', end: ' new' };
const TODO = ASKED['todo'] ?? {};
const MAIL = ASKED['mailbox'] ?? {};
const TEAM = ASKED['team'] ?? {};
const OLD = 'kb/To Do/Tasks/undated/Call.md';

// The notes and the list of a run that was killed before any record was saved.
const leftBy = async (asked: typeof EVERY): Promise<FilesFake> => {
  const disk = emptyDisk();
  const lines: string[] = [];
  const watching: FilesFake = {
    ...disk,
    writeText: async (path, text) => {
      if (path === LIST) lines.push(text);
      return disk.writeText(path, text);
    },
  };
  await runOn(watching, FIRST, asked);
  const left = withFolders(copyOf(disk));
  for (const path of [...left.written.keys()].filter((one) => /\/(?:\.sync-|\.note-texts)[^/]*$/.test(one) || one.startsWith('kb/_runs/'))) left.written.delete(path);
  left.written.set(LIST, lines.toSorted((one, other) => other.length - one.length)[0] ?? '');
  return left;
};

// Kills a run on this disk right after the note is there.
const killedAt = async (disk: FilesFake, turn: Turn, asked: typeof EVERY = {}, note: string): Promise<void> => {
  const isThere = (): boolean => notesIn(disk).some((path) => path.endsWith(note));
  const before = withFolders(copyOf(disk));
  for (let most = 1; most < 60 && !isThere(); most += 1) {
    disk.written.clear();
    for (const [path, text] of before.written) disk.written.set(path, text);
    await runOn(disk, turn, asked, killedAfter(disk, most).files).catch(() => undefined);
  }
  expect(isThere()).toBe(true);
};

const TODO_LEFT = await leftBy(TODO);
const MAIL_LEFT = await leftBy(MAIL);
const fresh = (disk: FilesFake): FilesFake => withFolders(copyOf(disk));
const mailOf = (disk: FilesFake, end: string): string => notesIn(disk).find((path) => path.endsWith(end)) ?? '';

describe('a note that a stopped run left', () => {
  it('goes to the archive as it is, the run says so, and the plan has no news of it', async () => {
    const disk = fresh(TODO_LEFT);
    const text = disk.written.get(OLD);
    expect(text).toBeDefined();

    const { shown } = await runOn(disk, CHANGED, TODO);

    expect(notesIn(disk)).toEqual(['kb/To Do/Tasks/undated/Call new.md']);
    expect(disk.written.get('kb/_archive/2026-09-12/To Do/Tasks/undated/Call.md')).toBe(text ?? '');
    expect(shown).toContain(
      'A run that was stopped, or a note that the disk refused, had left 1 file that no item has any more. Moved to kb/_archive/: kb/To Do/Tasks/undated/Call.md.'
    );
    const rows = [...disk.written].filter(([path]) => path.endsWith('/changes.jsonl')).map(([, rowsOf]) => rowsOf);
    expect(rows.join('')).not.toContain('removed');
    expect((await runOn(disk, { ...CHANGED, day: '2026-09-13' }, TODO)).shown).not.toMatch(LEFT_OR_BACK);
  });

  it('stays when somebody wrote in it, and is named once', async () => {
    const disk = fresh(TODO_LEFT);
    disk.written.set(OLD, `${disk.written.get(OLD) ?? ''}\nAsk Ben first.\n`);

    const { shown } = await runOn(disk, CHANGED, TODO);

    expect(disk.written.get(OLD)).toContain('Ask Ben first.');
    expect(shown).toContain('somebody may have written there. Still in place: kb/To Do/Tasks/undated/Call.md.');
    expect(linesOf(disk)).toStrictEqual([]);
    expect((await runOn(disk, { ...CHANGED, day: '2026-09-13' }, TODO)).shown).not.toContain('Call.md');
  });

  it('keeps the files beside it when somebody wrote in it', async () => {
    const disk = fresh(MAIL_LEFT);
    const note = mailOf(disk, '/budget.md');
    const beside = mailOf(disk, '/Seats.csv.md');
    disk.written.set(note, `${disk.written.get(note) ?? ''}\nAsk Ben first.\n`);

    await runOn(disk, CHANGED, MAIL);

    expect(notesIn(disk)).toContain(note);
    expect(notesIn(disk)).toContain(beside);
    expect(archivedIn(disk)).toStrictEqual([]);
  });

  it('waits while Microsoft refuses a part of the source', async () => {
    const disk = fresh(MAIL_LEFT);
    const note = mailOf(disk, '/budget.md');

    await runOn(disk, { ...CHANGED, isRefused: true }, MAIL);
    expect(notesIn(disk)).toContain(note);
    expect(linesOf(disk).join('')).toContain('/budget.md');

    await runOn(disk, { ...CHANGED, day: '2026-09-13' }, MAIL);
    expect(notesIn(disk)).not.toContain(note);
    expect(linesOf(disk)).toStrictEqual([]);
  });

  it('waits while the run reads another channel of the team only', async () => {
    const disk = await leftBy(TEAM);
    const plans = 'kb/Teams/Leads/Plans/2026-09-08/Launch.md';

    await runOn(disk, { ...CHANGED, answers: ['4', 'all', '1'] }, {});
    expect(notesIn(disk)).toContain(plans);
    expect(notesIn(disk)).not.toContain('kb/Teams/Leads/General/2026-09-08/Launch.md');

    await runOn(disk, { ...CHANGED, day: '2026-09-13' }, TEAM);
    expect(notesIn(disk)).not.toContain(plans);
  });

  it('waits when the list of chats is cut, also in the runs that do not name the cut again', async () => {
    const disk = emptyDisk();
    await runOn(disk, { ...FIRST, isCut: true }, ASKED['chats']);
    const note = 'kb/Chats/Budget/2026-09-08.md';
    await killedAt(disk, { day: '2026-09-11' }, ASKED['chats'], note);

    await runOn(disk, { ...CHANGED, isCut: true }, ASKED['chats']);

    expect(notesIn(disk)).toEqual([note]);
    expect(linesOf(disk)).toHaveLength(1);
  });

  it('waits when the list of a group names no thread, with or without a thread on record', async () => {
    const recorded = emptyDisk();
    await runOn(recorded, { ...FIRST, isGone: true }, ASKED['group']);
    for (const disk of [recorded, emptyDisk()]) {
      await killedAt(disk, { day: '2026-09-11' }, ASKED['group'], '/budget.md');
      const left = notesIn(disk);

      await runOn(disk, { ...CHANGED, isListEmpty: true }, ASKED['group']);

      expect(notesIn(disk)).toEqual(left);
      expect(archivedIn(disk)).toStrictEqual([]);
    }
  });

  it('waits while a run of the mailbox goes on with the queue of the one before, and reads no folder', async () => {
    const disk = emptyDisk();
    await killedAt(disk, FIRST, MAIL, '/budget.md');
    const note = mailOf(disk, '/budget.md');

    await runOn(disk, CHANGED, MAIL);
    expect(notesIn(disk)).toContain(note);

    await runOn(disk, { ...CHANGED, day: '2026-09-13' }, MAIL);
    expect(notesIn(disk)).not.toContain(note);
    expect(linesOf(disk)).toStrictEqual([]);
  });

  it('is found when its plan has another name since', async () => {
    const disk = emptyDisk();
    await runOn(disk, FIRST, ASKED['plan']);
    await killedAt(disk, CHANGED, ASKED['plan'], 'kb/Planner/Move/To do/Book new.md');

    const { shown } = await runOn(disk, { day: '2026-09-13', end: ' newer', plan: 'Office' }, { command: 'update', assumeYes: true });

    expect(notesIn(disk)).toEqual(['kb/Planner/Office/To do/Book newer.md']);
    expect(shown).toContain('Moved to kb/_archive/: kb/Planner/Move/To do/Book new.md.');
    expect(linesOf(disk)).toStrictEqual([]);
  });

  it('waits for its own plan, also when another plan is read completely', async () => {
    const disk = emptyDisk();
    await killedAt(disk, FIRST, ASKED['plan'], '/Book.md');
    const list = linesOf(disk);
    const other = createPlanReaderFake({ plans: [{ id: 'p2', title: 'Office', groupId: 'g1' }], buckets: { p2: [] }, tasks: { p2: [] } });

    const { outcome } = await runOn(disk, { ...CHANGED, readers: { plan: other } }, { planId: 'p2' });

    expect(outcome.ok).toBe(true);
    expect(notesIn(disk)).toEqual(['kb/Planner/Move/To do/Book.md']);
    expect(linesOf(disk)).toEqual(list);
  });

  it('is found when its source got another name before its first record was saved', async () => {
    const disk = fresh(TODO_LEFT);
    await runOn(disk, { ...CHANGED, list: 'Chores' }, TODO);
    expect(notesIn(disk)).toEqual(['kb/To Do/Chores/undated/Call new.md']);
  });

  it('is not touched by a dry run, nor by a run of another source', async () => {
    const disk = fresh(TODO_LEFT);
    const list = disk.written.get(LIST);

    await runOn(disk, CHANGED, { ...TODO, dryRun: true });
    await runOn(disk, CHANGED, { planId: 'p1' });

    expect(notesIn(disk)).toContain(OLD);
    expect(linesOf(disk)).toEqual((list ?? '').split('\n').filter((line) => line !== ''));
  });

  it('stays, and is not looked for any more, when its source was not read for 60 days', async () => {
    const disk = fresh(TODO_LEFT);
    await runOn(disk, { day: '2026-11-09' }, { planId: 'p1' });
    expect(linesOf(disk)).not.toStrictEqual([]);

    await runOn(disk, { day: '2026-11-10' }, { planId: 'p1' });

    expect(linesOf(disk)).toStrictEqual([]);
    expect(notesIn(disk)).toContain(OLD);
  });

  it('is found by a second computer that names the shared folder in another way', async () => {
    const disk = emptyDisk();
    for (const [path, text] of TODO_LEFT.written) disk.written.set(path.replace(/^kb\//, 'share/copy/'), text);

    await runOn(disk, { ...CHANGED, kbRoot: 'share/copy' }, TODO);

    expect([...disk.written.keys()].filter((path) => path.endsWith('/Call.md'))).toEqual(['share/copy/_archive/2026-09-12/To Do/Tasks/undated/Call.md']);
  });
});

describe('a list that is damaged', () => {
  const damaged: ReadonlyArray<readonly [string, (list: string) => string]> = [
    ['with its last line cut', (list) => list.trimEnd().slice(0, -9)],
    ['with something else in it', () => '{"path":7}\nnull\n[]\nnot json\n\u0000\u0000\n'],
    ['with a path out of the folder', (list) => list.replaceAll('To Do/Tasks/undated/', 'To Do/Tasks/../../../')],
    ['with another code', (list) => list.replaceAll(/"code":"[0-9a-f]{4}/g, '"code":"ffff')],
  ];
  for (const [name, damage] of damaged) {
    it(`moves nothing: ${name}`, async () => {
      const disk = fresh(TODO_LEFT);
      disk.written.set(LIST, damage(disk.written.get(LIST) ?? ''));

      const { outcome } = await runOn(disk, CHANGED, TODO);

      expect(outcome.ok).toBe(true);
      expect(notesIn(disk)).toEqual(['kb/To Do/Tasks/undated/Call new.md', OLD]);
      expect(archivedIn(disk)).toStrictEqual([]);
      expect(linesOf(disk)).toStrictEqual([]);
    });
  }

  it('that ends in a cut line loses only that one: the next line starts by itself', async () => {
    const disk = fresh(TODO_LEFT);
    disk.written.set(LIST, `${disk.written.get(LIST) ?? ''}{"path":"To Do/Tasks/Ca`);

    // This run is killed right after its first note, whose title is another one in the next.
    const isLeft = (): boolean => notesIn(disk).includes('kb/To Do/Tasks/undated/Call new.md');
    for (let most = 1; most < 20 && !isLeft(); most += 1) await runOn(disk, CHANGED, TODO, killedAfter(disk, most).files).catch(() => undefined);
    expect(isLeft()).toBe(true);
    await runOn(disk, { day: '2026-09-13', end: ' newer' }, TODO);

    expect(notesIn(disk)).toEqual(['kb/To Do/Tasks/undated/Call newer.md']);
  });
});

describe('a disk that refuses', () => {
  it('the list: the notes come all the same', async () => {
    const disk = emptyDisk();
    const { outcome } = await runOn(disk, FIRST, TODO, {
      ...disk,
      writeText: async (path, text) => (path === LIST ? { ok: false, error: { kind: 'write-failed', path, message: 'full' } } : disk.writeText(path, text)),
    });
    expect(outcome.ok).toBe(true);
    expect(notesIn(disk)).toEqual([OLD]);
  });

  it('the move: the note stays, and the next run moves it', async () => {
    const disk = fresh(TODO_LEFT);
    const { shown } = await runOn(disk, CHANGED, TODO, { ...disk, move: async (_, to) => ({ ok: false, error: { kind: 'write-failed', path: to, message: 'busy' } }) });
    expect(shown).not.toMatch(LEFT_OR_BACK);
    expect(notesIn(disk)).toContain(OLD);

    await runOn(disk, { ...CHANGED, day: '2026-09-13' }, TODO);
    expect(notesIn(disk)).not.toContain(OLD);
  });
});
