import { describe, expect, it } from 'bun:test';
import { foldersOf } from '../domain/folder-owner.ts';
import type { FiledKind } from '../domain/folder-owner.ts';
import { err, ok } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createOwnerOf, folderFor, heldFolder } from './folder-owner.ts';

const record = (kind: string, id: string, name: string): string => JSON.stringify({ version: 1, source: { kind, id, name }, lastRun: '2026-09-10T10:00:00Z' });

const lookFor = async (
  kind: FiledKind,
  sources: ReadonlyArray<readonly [string, string]>,
  holds: Readonly<Record<string, string>>
): Promise<{ found: unknown[]; reads: string[] }> => {
  const category = foldersOf({ kind, id: 'x', name: 'x' }).plain.split('/')[0] ?? '';
  const disk = createFilesFake({
    texts: Object.fromEntries(Object.entries(holds).map(([name, id]) => [`kb/${category}/${name}/.sync-state.json`, record(kind, id, name)])),
    directories: { [`kb/${category}`]: Object.keys(holds) },
  });
  const reads: string[] = [];
  const files: typeof disk = {
    ...disk,
    readText: async (path) => {
      reads.push(path);
      return disk.readText(path);
    },
  };
  const deps = { files, kbRoot: 'kb', ownerOf: createOwnerOf({ files, kbRoot: 'kb', tree: async () => ok([]) }) };
  const found: unknown[] = [];
  for (const [id, name] of sources) found.push(await folderFor(deps, { kind, id, name }, foldersOf({ kind, id, name })));
  return { found, reads: reads.filter((path) => path.includes('/Unrelated/')) };
};

describe('the folder of a source that has another name now', () => {
  it('is the one whose record names the source, and the records of the others are read one time for all sources of a run', async () => {
    const { found, reads } = await lookFor(
      'todo',
      [
        ['l1', 'New name'],
        ['l2', 'Second'],
        ['l3', 'Third'],
      ],
      { 'Old name': 'l1', Unrelated: 'l9' }
    );

    expect(found).toEqual([ok('To Do/Old name'), ok('To Do/Second'), ok('To Do/Third')]);
    expect(reads).toHaveLength(1);
  });

  it('is the one with the name of today, when an older version made two', async () => {
    const { found } = await lookFor('team', [['t1', 'New name']], { 'Old name': 't1', 'New name': 't1' });

    expect(found).toEqual([ok('Teams/New name')]);
  });

  it('is a new one for a plan, whose folder follows its name', async () => {
    const { found } = await lookFor('plan', [['p1', 'New name']], { 'Old name': 'p1' });

    expect(found).toEqual([ok('Planner/New name')]);
  });

  // Two folders that an older version made for team t1, and no good record in the one with the name of today.
  const twoFolders = async (today: 'damaged' | 'gone' | 'refused'): Promise<unknown[]> => {
    const state = 'kb/Teams/New name/.sync-state.json';
    const disk = createFilesFake({
      texts: {
        'kb/Teams/Old name/.sync-state.json': record('team', 't1', 'Old name'),
        'kb/Teams/New name/a.md': '---\nteam_id: t1\n---\n',
        ...(today === 'damaged' ? { [state]: '' } : {}),
      },
      directories: { 'kb/Teams': ['Old name', 'New name'] },
    });
    const refused = err({ kind: 'read-failed', path: state, message: 'EBUSY' } as const);
    const files: typeof disk = { ...disk, readText: async (path) => (today === 'refused' && path === state ? refused : disk.readText(path)) };
    const tree = async (folder: string): ReturnType<Parameters<typeof createOwnerOf>[0]['tree']> =>
      ok([...disk.written.keys()].filter((path) => path.startsWith(`${folder}/`)).map((path) => ({ path, size: 1, modified: '' })));
    const deps = { files, kbRoot: 'kb', ownerOf: createOwnerOf({ files, kbRoot: 'kb', tree }) };
    const source = { kind: 'team', id: 't1', name: 'New name' } as const;
    return [await folderFor(deps, source, foldersOf(source)), await heldFolder(deps, source, foldersOf(source))];
  };

  it('stays the one with the name of today when its record is damaged or gone and its notes say whose it is', async () => {
    expect(await twoFolders('damaged')).toEqual([ok('Teams/New name'), undefined]);
    expect(await twoFolders('gone')).toEqual([ok('Teams/New name'), undefined]);
  });

  it('is none while the disk refuses the record of the one with the name of today', async () => {
    const [place, held] = await twoFolders('refused');

    expect(place).toMatchObject({ ok: false, error: { cause: 'read-failed' } });
    expect(held).toBe('Teams/New name');
  });

  it('is the one with the old name when the one with the name of today is of another source', async () => {
    const { found } = await lookFor('team', [['t1', 'New name']], { 'Old name': 't1', 'New name': 't2' });

    expect(found).toEqual([ok('Teams/Old name')]);
  });
});
