import { describe, expect, it } from 'bun:test';
import { ok } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createOwnerOf, folderFor } from './folder-owner.ts';
import type { Owner } from './folder-owner.ts';

const TEAM = { kind: 'team', id: 't1', name: 'New name' } as const;
const FOLDERS = { plain: 'Teams/New name', suffixed: 'Teams/New name-1234' };
const record = (id: string): string => JSON.stringify({ version: 1, source: { kind: 'team', id, name: 'Any' } });
const tree = async (): ReturnType<Parameters<typeof createOwnerOf>[0]['tree']> => ok([]);

describe('the folder whose record names a source', () => {
  it('is the first of two that name it, and one with a damaged record is passed over', async () => {
    const texts = { 'kb/Teams/A/.sync-state.json': '{', 'kb/Teams/B/.sync-state.json': record('t1'), 'kb/Teams/C/.sync-state.json': record('t1') };
    const files = createFilesFake({ texts, directories: { 'kb/Teams': ['A', 'B', 'C'] } });

    expect(await createOwnerOf({ files, tree, kbRoot: 'kb' }).placeOf?.('Teams', TEAM)).toBe('Teams/B');
  });

  it('is none when the folders cannot be listed', async () => {
    const { readText } = createFilesFake({ texts: { 'kb/Teams/B/.sync-state.json': record('t1') } });

    expect(await createOwnerOf({ files: { readText }, tree, kbRoot: 'kb' }).placeOf?.('Teams', TEAM)).toBeUndefined();
    expect(await createOwnerOf({ files: createFilesFake(), tree, kbRoot: 'kb' }).placeOf?.('Teams', TEAM)).toBeUndefined();
  });
});

describe('the folder of a source, when a record named it under an old name at the start of the run', () => {
  const placed = async (seen: Readonly<Record<string, Owner>>): Promise<unknown> => {
    const ownerOf = Object.assign(async (folder: string): Promise<Owner> => seen[folder] ?? 'free', { placeOf: async () => 'Teams/Old name' });
    const names = Object.keys(seen).map((folder) => folder.slice('Teams/'.length));
    return folderFor({ ownerOf, files: createFilesFake({ directories: { 'kb/Teams': names } }), kbRoot: 'kb' }, TEAM, FOLDERS);
  };

  it('is that one while its record still says so, and a new one when it does not', async () => {
    expect(await placed({ 'Teams/Old name': 'recorded' })).toEqual(ok('Teams/Old name'));
    expect(await placed({ 'Teams/Old name': 'other' })).toEqual(ok('Teams/New name'));
  });

  it('is the one with the name of today in other letters when its notes are of the source', async () => {
    expect(await placed({ 'Teams/Old name': 'recorded', 'Teams/NEW NAME': 'own' })).toEqual(ok('Teams/NEW NAME'));
  });

  it('is the one with the name of today, or its second one, only when that one can be of the source', async () => {
    const old = { 'Teams/Old name': 'recorded' } as const;
    const refused = { refused: { step: 'readState', cause: 'read-failed', message: 'locked' } } as const;

    expect(await placed({ ...old, 'Teams/New name': 'own' })).toEqual(ok('Teams/New name'));
    expect(await placed({ ...old, 'Teams/New name': 'other', 'Teams/New name-1234': 'own' })).toEqual(ok('Teams/New name-1234'));
    expect(await placed({ ...old, 'Teams/New name': 'other', 'Teams/New name-1234': 'free' })).toEqual(ok('Teams/Old name'));
    expect(await placed({ ...old, 'Teams/New name': 'free', 'Teams/New name-1234': 'own' })).toEqual(ok('Teams/Old name'));
    expect(await placed({ ...old, 'Teams/New name': refused })).toEqual({ ok: false, error: refused.refused });
  });
});
