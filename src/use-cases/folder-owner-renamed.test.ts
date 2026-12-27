import { describe, expect, it } from 'bun:test';
import { foldersOf } from '../domain/folder-owner.ts';
import type { FiledKind } from '../domain/folder-owner.ts';
import { ok } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createOwnerOf, folderFor } from './folder-owner.ts';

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
});
