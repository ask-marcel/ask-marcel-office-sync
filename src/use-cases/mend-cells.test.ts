import { describe, expect, it } from 'bun:test';
import { err, ok } from '../domain/result.ts';
import type { Result } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake, FilesFakeSeed } from '../test-helpers/files-fake.ts';
import { changeState } from '../test-helpers/change-state.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { FOLDERS, message, run } from '../test-helpers/repair-world.ts';
import type { World } from '../test-helpers/repair-world.ts';
import { mendCells } from './mend-carried.ts';
import type { MendCarriedDeps, MendedCells } from './mend-carried.ts';
import type { ArchiveEntry, DriveReaderError } from './ports/drive-reader.ts';

const CUT = '| Region;Amount |  |\n| --- | --- |\n| North;1 | 50 |';
const RIGHT = '| Region | Amount |\n| --- | --- |\n| North | 1,50 |';
const NO_FILES: MendedCells = { mended: 0, refused: [], isFound: false, left: [] };

const noteOf = (stamp: string, body: string): string => `---\nsource: https://example.com/x\n${stamp}\n---\n\n${body}\n`;

const TABLE = 'kb/Docs/Fwd.eml/Seats.csv';
const ZIP = 'kb/Docs/Papers.zip/Papers.zip';
const IN_ZIP = 'kb/Docs/Papers.zip/in/Seats.csv.md';
const PAGE = 'kb/Docs/Papers.zip/in/Page.html.md';
const HELD: Readonly<Record<string, string>> = {
  [TABLE]: 'raw',
  [`${TABLE}.md`]: noteOf('original: ./Seats.csv', CUT),
  [ZIP]: 'raw',
  [IN_ZIP]: noteOf('zip_entry: in/Seats.csv', CUT),
  [PAGE]: noteOf('zip_entry: in/Page.html', 'a; page'),
};

type Reads = { readonly table?: Result<string, DriveReaderError>; readonly archive?: Result<ReadonlyArray<ArchiveEntry>, DriveReaderError> };

const mend = async (
  files: FilesFake,
  { table = ok(RIGHT), archive = ok([{ path: 'in/Seats.csv', text: RIGHT }]) }: Reads = {}
): Promise<{ done: MendedCells; read: ReadonlyArray<string> }> => {
  const read: string[] = [];
  const reader: MendCarriedDeps['reader'] = {
    localMarkdown: async (path) => {
      read.push(path);
      return table;
    },
    localArchive: async (path) => {
      read.push(path);
      return archive;
    },
  };
  return { done: await mendCells({ files, logger: createLoggerFake(), reader }, Object.keys(HELD)), read };
};

const filesWith = (over: Readonly<Record<string, string>> = {}, seed: FilesFakeSeed = {}): FilesFake => createFilesFake({ ...seed, texts: { ...HELD, ...over } });

describe('the tables of a saved mail and of a zip that were cut at the wrong places', () => {
  it('are made again from the disk, each under the stamp it has, and no other note', async () => {
    const files = filesWith();

    expect(await mend(files)).toEqual({ done: { mended: 2, refused: [], isFound: true, left: [] }, read: [TABLE, ZIP] });
    expect(files.written.get(`${TABLE}.md`)).toBe(noteOf('original: ./Seats.csv', RIGHT));
    expect(files.written.get(IN_ZIP)).toBe(noteOf('zip_entry: in/Seats.csv', RIGHT));
    expect(files.written.get(PAGE)).toBe(HELD[PAGE]);
    expect(await mend(files)).toEqual({ done: NO_FILES, read: [] });
  });

  it('are not written and not counted when a second read gives the same', async () => {
    const files = filesWith();

    expect((await mend(files, { table: ok(CUT), archive: ok([{ path: 'in/Seats.csv', text: CUT }]) })).done).toEqual({ ...NO_FILES, isFound: true });
    expect(files.writeLog).toStrictEqual([]);
  });

  it('keep their notes, and are named, when the original cannot be read', async () => {
    const files = filesWith();
    const gone = err({ kind: 'permanent', message: 'ENOENT' } as const);

    expect((await mend(files, { table: gone, archive: gone })).done).toEqual({ ...NO_FILES, isFound: true, left: [`${TABLE}.md`, IN_ZIP] });
    expect(files.writeLog).toStrictEqual([]);
  });

  it('are left for the next run when the read failed for a reason that can pass', async () => {
    const files = filesWith();
    const busy = err({ kind: 'transient', message: 'busy' } as const);
    const { done } = await mend(files, { table: busy, archive: busy });

    expect(done).toEqual({ mended: 0, isFound: true, left: [], refused: [`${TABLE}.md`, IN_ZIP].map((note) => ({ note, reason: 'transient: busy' })) });
  });

  it('are left for the next run when the disk does not give a note', async () => {
    const files = filesWith({}, { failReadWith: { kind: 'read-failed', path: '', message: 'EBUSY' } });
    const { done } = await mend(files);

    expect([done.isFound, done.mended, done.refused.length]).toEqual([true, 0, 2]);
  });
});

const item = {
  id: 'i1',
  name: 'Papers.zip',
  kind: 'file',
  size: 10,
  path: 'Papers.zip',
  lastModified: message.received,
  cTag: 'v1',
  webUrl: 'https://contoso.sharepoint.com/Papers.zip',
} as const;
const attached = { id: 'a1', name: 'Papers.zip', kind: 'file', contentType: '', size: 10, isInline: false } as const;

const worldOf = (text: string, isNew: boolean): World => ({
  text,
  now: isNew ? '2026-09-10T10:00:00Z' : '2026-09-11T10:00:00Z',
  mail: { bodies: { m1: 'See the file' }, attachments: { m1: [attached] }, links: {} },
  drive: { pages: [{ items: isNew ? [item] : [], deltaLink: 'c1', skipped: 0 }], items: { i1: item }, archiveEntries: [{ path: 'Seats.csv', text }] },
});

describe('a zip with such a table', () => {
  for (const [place, ask, state] of [
    ['a library', { siteId: 's1', driveIds: ['d1'] }, 'kb/SharePoint sites/Papers/.sync-state.json'],
    ['a mail', { mailbox: true }, 'kb/Mailbox/.sync-state.json'],
  ] as const) {
    it(`gets the right table in ${place} from the disk, and the record says that it was done`, async () => {
      const files = createFilesFake(FOLDERS);
      await run(files, { ...ask, command: 'sync' }, worldOf(CUT, true));
      await changeState(files, state, (text) => JSON.stringify(JSON.parse(text, (key, value: unknown) => (key === 'cellsAsked' ? undefined : value))));
      const shown = await run(files, ask, worldOf(RIGHT, false));
      const [, note] = [...files.written].find(([path]) => !path.includes('/_archive/') && path.endsWith('/Seats.csv.md')) ?? [];

      expect(note).toContain('| North | 1,50 |');
      expect(shown).toContain('1 file of ');
      expect(shown).not.toContain('somebody');
      expect(files.written.get(state)).toContain('"cellsAsked": true');
    });
  }
});

describe('a library with such a table and a zip with another one', () => {
  it('gets both right in one run', async () => {
    const files = createFilesFake(FOLDERS);
    const table = { ...item, id: 'i2', name: 'Costs.csv', path: 'Costs.csv' };
    const both = (text: string, isNew: boolean): World => {
      const world = worldOf(text, isNew);
      return {
        ...world,
        drive: { ...world.drive, pages: [{ items: isNew ? [item, table] : [], deltaLink: 'c1', skipped: 0 }], items: { i1: item, i2: table }, markdown: { i2: text } },
      };
    };
    const ask = { siteId: 's1', driveIds: ['d1'] };
    await run(files, { ...ask, command: 'sync' }, both(CUT, true));
    await changeState(files, 'kb/SharePoint sites/Papers/.sync-state.json', (text) =>
      JSON.stringify(JSON.parse(text, (key, value: unknown) => (key === 'cellsAsked' ? undefined : value)))
    );

    expect(await run(files, ask, both(RIGHT, false))).toContain('2 files of Papers');
    expect([...files.written].flatMap(([path, text]) => (path.endsWith('.csv.md') ? [text.includes('| North | 1,50 |')] : []))).toEqual([true, true]);
  });
});
