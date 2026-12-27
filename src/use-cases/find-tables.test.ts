import { describe, expect, it } from 'bun:test';
import { emptyCalendarState } from '../domain/calendar-state.ts';
import type { CalendarState, EventRecord } from '../domain/calendar-state.ts';
import { cutCellsRemark } from '../domain/mended-notes.ts';
import { err } from '../domain/result.ts';
import type { DriveState } from '../domain/site-state.ts';
import { createCalendarReaderFake } from '../test-helpers/calendar-reader-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { findCellCards, isCutTable, notesToRepair } from './find-cut-cards.ts';
import { withWholeLists } from './find-cut-events.ts';
import { cutTables } from './lacking-notes.ts';

const CUT = '| Region;Amount |  |\n| --- | --- |\n| North;1 | 50 |\n';
const RIGHT = '| Region | Amount |\n| --- | --- |\n| North | 1,50 |\n';
const [WRONG, WHOLE, HELD_OPEN, GONE] = ['kb/_attachments/a.csv.md', 'kb/_attachments/b.csv.md', 'kb/_attachments/c.csv.md', 'kb/_attachments/d.csv.md'];
const PAGE = 'kb/_attachments/e.html.md';
const PAGE_HELD_OPEN = 'kb/_attachments/f.html.md';

// The disk with a wrong table, a right one, one that is open in another program, a page that looks like a wrong one, and one that is open.
const disk = (): FilesFake => {
  const files = createFilesFake({ texts: { [WRONG]: CUT, [WHOLE]: RIGHT, [HELD_OPEN]: CUT, [PAGE]: CUT } });
  return { ...files, readText: async (path) => ([HELD_OPEN, PAGE_HELD_OPEN].includes(path) ? err({ kind: 'read-failed', path, message: 'EBUSY' }) : files.readText(path)) };
};
const ALL = [WRONG, WHOLE, HELD_OPEN, GONE, PAGE, PAGE_HELD_OPEN];

describe('the tables that were cut at the wrong places', () => {
  it('are those whose note shows it, and those that the disk does not give now', async () => {
    expect([...(await findCellCards(disk(), ALL))]).toEqual([
      [WRONG, CUT],
      [HELD_OPEN, undefined],
    ]);
  });

  it('are known by the kind of the file and the text of the note', () => {
    expect([isCutTable(WRONG, CUT), isCutTable(WRONG, undefined), isCutTable(WRONG, RIGHT), isCutTable(PAGE, CUT), isCutTable(PAGE, undefined)]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it('are found in a library too, until its record says that they were asked for', async () => {
    const items = Object.fromEntries(ALL.map((note) => [note, { path: note.slice(0, -'.md'.length), cTag: '', lastModified: '', outputs: [note] }]));
    const known = { name: 'Documents', pending: [], retry: {}, items } as unknown as DriveState;

    expect(await cutTables(disk(), known)).toEqual([WRONG, HELD_OPEN]);
    expect(await cutTables(disk(), { ...known, cellsAsked: true })).toStrictEqual([]);
  });

  it('are named with their number and their notes when they could not be read again', () => {
    expect(cutCellsRemark([], 'Papers')).toBeUndefined();
    expect(cutCellsRemark(['a.md'], 'Papers')).toBe('1 CSV file of Papers, copied before, could not be read again. The columns and the numbers in its note can be wrong: a.md');
    expect(cutCellsRemark(['a.md', 'b.md'], 'Papers')).toBe(
      '2 CSV files of Papers, copied before, could not be read again. The columns and the numbers in their notes can be wrong: a.md, b.md'
    );
  });
});

describe('the meetings with such a table', () => {
  const event = (id: string, note: string, over: Partial<EventRecord> = {}): readonly [string, EventRecord] => [
    id,
    { file: `kb/Calendar/${id}.md`, lastModified: '', subject: id, outputs: [`kb/Calendar/${id}.md`, note], ...over },
  ];
  const look = async (
    events: ReadonlyArray<readonly [string, EventRecord]>,
    over: Partial<CalendarState> = {}
  ): Promise<{ owed: ReadonlyArray<string>; cut: ReadonlyArray<string>; asked: unknown }> => {
    const state = { ...emptyCalendarState(), events: Object.fromEntries(events), ...over };
    const looked = await withWholeLists({ files: disk(), reader: createCalendarReaderFake() }, state, new Set(['removed']), 1);
    const owed = Object.entries(looked.state.events).flatMap(([id, record]) => (record.owed === true ? [id] : []));
    return { owed, cut: [...looked.cut.keys()], asked: looked.state.cellsAsked };
  };

  it('are written again, but not one that is deleted, and the record says that it was asked for', async () => {
    expect(await look([event('a', WRONG), event('b', WHOLE), event('removed', WRONG)])).toEqual({ owed: ['a'], cut: [WRONG], asked: true });
  });

  it('are asked for one time also when the list of their files is read in the same run', async () => {
    expect(await look([event('a', WRONG)], { unlisted: ['a'] })).toEqual({ owed: ['a'], cut: [WRONG], asked: true });
    expect(await look([event('b', WHOLE)], { unlisted: ['b'] })).toMatchObject({ cut: [], asked: undefined });
  });

  it('are none when the copy has no such table, or asked for it before, or writes the meeting again in any case', async () => {
    expect(await look([event('b', WHOLE)])).toEqual({ owed: [], cut: [], asked: undefined });
    expect(await look([event('a', WRONG)], { cellsAsked: true })).toEqual({ owed: [], cut: [], asked: true });
    expect(await look([event('a', WRONG, { owed: true })])).toEqual({ owed: ['a'], cut: [], asked: undefined });
  });
});

describe('the notes that a repair still has to write', () => {
  const [MAIL, INSIDE, LOUD] = ['kb/_attachments/Talk.eml.md', 'kb/_attachments/Talk/Plan.pdf.md', 'kb/_attachments/Loud.eml.md'];
  const files = createFilesFake({ texts: { [MAIL]: 'Yes.', [INSIDE]: 'Plan', [LOUD]: '**Subject:** Talk\n\n<html><body><p>Hello</p></body></html>', [WRONG]: CUT } });
  const held = [MAIL, INSIDE, LOUD, WRONG];

  it('are those of each card that lacks a part, with the files of a saved mail', async () => {
    expect(await notesToRepair(files, held)).toEqual([MAIL, INSIDE, LOUD, WRONG]);
    expect(await notesToRepair(files, held, async () => false)).toEqual([MAIL, INSIDE, LOUD, WRONG]);
  });

  it('are not those of a saved mail that shows no loss and is as this version wrote it', async () => {
    const asked: string[] = [];
    const isDone = async (card: string): Promise<boolean> => {
      asked.push(card);
      return true;
    };

    expect(await notesToRepair(files, held, isDone)).toEqual([LOUD, WRONG]);
    expect(asked).toEqual([MAIL]);
  });

  it('are those of a saved mail that the disk does not give', async () => {
    const refusing = { readText: async (path: string) => err({ kind: 'read-failed', path, message: 'EBUSY' } as const) };

    expect(await notesToRepair(refusing, [MAIL], async () => true)).toEqual([MAIL]);
  });
});
