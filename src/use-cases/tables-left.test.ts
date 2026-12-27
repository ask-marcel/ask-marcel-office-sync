import { describe, expect, it } from 'bun:test';
import { err, ok } from '../domain/result.ts';
import type { DriveState } from '../domain/site-state.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { cutTables, tablesLeft } from './lacking-notes.ts';
import { mendCells } from './mend-carried.ts';

const CUT = '| Region;Amount |  |\n| --- | --- |\n| North;1 | 50 |\n';
const RIGHT = '| Region | Amount |\n| --- | --- |\n| North | 1,50 |\n';

const libraryWith = (over: Readonly<Record<string, unknown>> = {}, outputs: ReadonlyArray<string> = ['kb/a.csv.md']): DriveState =>
  ({ name: 'Documents', pending: [], retry: {}, items: { i1: { path: 'a.csv', cTag: '', lastModified: '', outputs } }, ...over }) as unknown as DriveState;

describe('the tables of a library whose note stays cut at the wrong places', () => {
  const ASKED = libraryWith({ lacking: ['i1'] });
  const left = async (queued: DriveState | undefined, after: DriveState | undefined, note = CUT): Promise<ReadonlyArray<string>> =>
    tablesLeft(createFilesFake({ texts: { 'kb/a.csv.md': note } }), ['i1'], queued, after);

  it('are none when the file was read again, whatever the note says', async () => {
    expect(await left(ASKED, libraryWith())).toStrictEqual([]);
    expect(await left(ASKED, libraryWith({ lacking: ['i2'], retry: { i2: {} } }))).toStrictEqual([]);
  });

  it('are those that wait for another try, or that nobody asked for', async () => {
    expect(await left(ASKED, libraryWith({ lacking: ['i1'] }))).toEqual(['kb/a.csv.md']);
    expect(await left(ASKED, libraryWith({ retry: { i1: {} } }))).toEqual(['kb/a.csv.md']);
    expect(await left(libraryWith(), libraryWith())).toEqual(['kb/a.csv.md']);
    expect(await left(libraryWith({ lacking: ['i2'] }), libraryWith())).toEqual(['kb/a.csv.md']);
    expect(await left(undefined, libraryWith())).toEqual(['kb/a.csv.md']);
  });

  it('are none when the note is right, is gone, or the library is not there any more', async () => {
    expect(await left(undefined, libraryWith(), RIGHT)).toStrictEqual([]);
    expect(await left(undefined, libraryWith({}, []))).toStrictEqual([]);
    expect(await left(undefined, libraryWith({}, ['kb/b.csv.md']))).toStrictEqual([]);
    expect(await left(ASKED, undefined)).toStrictEqual([]);
  });

  it('are not looked for in a file that has no note', async () => {
    expect(await cutTables({ readText: async (path) => err({ kind: 'read-failed', path, message: 'EBUSY' }) }, libraryWith({}, []))).toStrictEqual([]);
  });
});

describe('two zips with tables, of which one is cut at the wrong places', () => {
  const [ZIP, OTHER] = ['kb/Papers.zip/Papers.zip', 'kb/Other.zip/Other.zip'];
  const [WRONG, WHOLE, FAR] = ['kb/Papers.zip/a.csv.md', 'kb/Papers.zip/b.csv.md', 'kb/Other.zip/c.csv.md'];
  const noteOf = (name: string, body: string): string => `---\nsource: https://example.com/x\nzip_entry: ${name}\n---\n\n${body}`;
  const texts = { [ZIP]: 'raw', [OTHER]: 'raw', [WRONG]: noteOf('a.csv', CUT), [WHOLE]: noteOf('b.csv', RIGHT), [FAR]: noteOf('c.csv', RIGHT) };

  it('read only the zip with it again, and name only that note when the zip cannot be read', async () => {
    const read: string[] = [];
    const reader = {
      localMarkdown: async () => ok(''),
      localArchive: async (path: string) => {
        read.push(path);
        return err({ kind: 'permanent', message: 'ENOENT' } as const);
      },
    };
    const done = await mendCells({ files: createFilesFake({ texts }), logger: createLoggerFake(), reader }, Object.keys(texts));

    expect(await mendCells({ files: createFilesFake(), logger: createLoggerFake(), reader }, Object.keys(texts))).toMatchObject({ isFound: false, left: [] });
    expect([read, done.left, done.refused, done.isFound]).toEqual([[ZIP], [WRONG], [], true]);
  });
});
