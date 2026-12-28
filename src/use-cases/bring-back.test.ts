import { describe, expect, it } from 'bun:test';
import type { MovedAside } from '../domain/moved-aside.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createBringBack } from './bring-back.ts';
import type { BringBackDeps, BroughtBack } from './bring-back.ts';

const moveTo = (day: string, path = 'People/a.md'): MovedAside => ({ path, aside: `_archive/${day}/${path}`, day, source: 'people' });
const [FIRST, SECOND] = [moveTo('2026-09-10'), moveTo('2026-09-11')];
const heldAside = (...moves: ReadonlyArray<MovedAside>): FilesFake => createFilesFake({ texts: Object.fromEntries(moves.map(({ aside, day }) => [`kb/${aside}`, day])) });

const bring = async (disk: FilesFake, moves: ReadonlyArray<MovedAside>, over: Partial<BringBackDeps> = {}): Promise<BroughtBack> =>
  createBringBack({ disk, move: disk.move, namesIn: async () => new Set(['People/a.md']), isOfStop: async () => false, kbRoot: 'kb', ...over })(moves, new Set(['People']));

describe('a file that a stopped run moved under the archive', () => {
  it('is back in its place with the text of the last move, and an older copy stays', async () => {
    const disk = heldAside(FIRST, SECOND);
    expect(await bring(disk, [FIRST, SECOND])).toEqual({ back: ['People/a.md'], waits: [] });
    expect(Object.fromEntries(disk.written)).toEqual({ 'kb/People/a.md': '2026-09-11', [`kb/${FIRST.aside}`]: '2026-09-10' });
  });

  it('is not the text that a stopped run wrote there, which can be of another item, while there is another one', async () => {
    const disk = heldAside(FIRST, SECOND);
    const isOfStop = async ({ day }: MovedAside): Promise<boolean> => day === SECOND.day;
    expect((await bring(disk, [FIRST, SECOND], { isOfStop })).back).toEqual(['People/a.md']);
    expect(disk.written.get('kb/People/a.md')).toBe(FIRST.day);

    expect((await bring(heldAside(SECOND), [FIRST, SECOND], { isOfStop })).back).toEqual(['People/a.md']);
    const alone = heldAside(FIRST);
    const fails = async (): Promise<boolean> => {
      throw new Error('asked for a path that was moved one time');
    };
    expect((await bring(alone, [FIRST], { isOfStop: fails })).back).toEqual(['People/a.md']);
  });

  it('stays there when the record names only its note, or another file whose name differs only in its capitals', async () => {
    const beside = moveTo('2026-09-10', 'People/a/_attachments/x.csv');
    expect((await bring(heldAside(FIRST, beside), [FIRST, beside])).back).toEqual(['People/a.md']);
    for (const names of [['People/A.md'], ['People/A.md', 'People/a.md']]) {
      expect(await bring(heldAside(FIRST), [FIRST], { namesIn: async () => new Set(names) })).toEqual({ back: [], waits: [] });
    }
  });

  it('stays there when no record names it, when its place is taken, or when it is not there any more', async () => {
    const taken = heldAside(FIRST);
    taken.written.set('kb/People/a.md', 'new');
    for (const [disk, names] of [
      [heldAside(FIRST), 'People/b.md'],
      [taken, 'People/a.md'],
      [createFilesFake(), 'People/a.md'],
    ] as const) {
      const before = Object.fromEntries(disk.written);
      expect(await bring(disk, [FIRST], { namesIn: async () => new Set([names]) })).toEqual({ back: [], waits: [] });
      expect(Object.fromEntries(disk.written)).toEqual(before);
    }
  });

  it('waits when the record does not read, when the disk does not say what is at its place, or when it does not move', async () => {
    const disk = heldAside(FIRST);
    const refused = async (path: string): ReturnType<FilesFake['move']> => ({ ok: false, error: { kind: 'write-failed', path, message: 'busy' } });
    const worlds: ReadonlyArray<Partial<BringBackDeps>> = [
      { namesIn: async () => undefined },
      { move: refused },
      { disk: { exists: async (path) => ({ ok: false, error: { kind: 'read-failed', path, message: 'busy' } }) } },
    ];
    for (const over of worlds) expect(await bring(disk, [FIRST], over)).toEqual({ back: [], waits: [FIRST] });
  });

  it('waits when the disk says that it is in the archive, and not what is at its place', async () => {
    const disk = heldAside(FIRST);
    const exists: FilesFake['exists'] = async (path) => (path === 'kb/People/a.md' ? { ok: false, error: { kind: 'read-failed', path, message: 'busy' } } : disk.exists(path));
    expect(await bring(disk, [FIRST], { disk: { exists } })).toEqual({ back: [], waits: [FIRST] });
    expect(disk.moves).toStrictEqual([]);
  });

  it('is alone also when a file with another name was moved too', async () => {
    const other = moveTo('2026-09-10', 'People/b.md');
    const isOfStop = async (): Promise<boolean> => {
      throw new Error('asked for a path that was moved one time');
    };
    const { back } = await bring(heldAside(FIRST, other), [FIRST, other], { isOfStop, namesIn: async () => new Set([FIRST.path, other.path]) });
    expect(new Set(back)).toEqual(new Set([FIRST.path, other.path]));
  });

  it('reads no record when there is no line', async () => {
    const namesIn: BringBackDeps['namesIn'] = async () => {
      throw new Error('read');
    };
    expect(await bring(createFilesFake(), [], { namesIn })).toEqual({ back: [], waits: [] });
  });
});
