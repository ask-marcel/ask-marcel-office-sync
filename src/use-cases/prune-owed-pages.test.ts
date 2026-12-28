import { describe, expect, it } from 'bun:test';
import { emptyChatsState, serializeChatsState } from '../domain/chat-state.ts';
import type { ChatRecord } from '../domain/chat-state.ts';
import { ok } from '../domain/result.ts';
import type { SyncedSource } from '../domain/sync-state.ts';
import { emptyTeamState, serializeTeamState, withPost } from '../domain/team-state.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPruneDiskFake } from '../test-helpers/prune-disk-fake.ts';
import { createPrune } from './prune.ts';

// A prune was killed after its state save, with files owed in two folders: the next one draws the pages of both, and of no other.

const prune = async (files: FilesFake, sources: ReadonlyArray<SyncedSource>): Promise<void> => {
  const done = await createPrune({
    ...{ files, disk: createPruneDiskFake(files), logger: createLoggerFake(), kbRoot: 'kb', timezone: 'UTC' },
    today: () => '2026-12-02',
    sources: async () => ok(sources),
    owesDelete: async () => undefined,
  })({ days: 7, dryRun: false, skip: [], keepFolders: [], keepList: new Set(), recordChanges: async () => ok(undefined) });
  expect(done.ok).toBe(true);
};

const FOLDERS = ['One', 'Two', 'Three'];

describe('the pages of the folders where a killed prune left files', () => {
  it('are drawn again for each chat that has one', async () => {
    const chat = (name: string): ChatRecord => ({
      ...{ name, folder: name, kind: 'group', lastMessageAt: '2026-12-01T09:00:00Z' },
      days: { '2026-12-01': { file: `kb/Chats/${name}/2026-12-01.md`, hash: 'h', messages: 1 } },
    });
    const owed = ['kb/Chats/One/2026-09-01.md', 'kb/Chats/Two/2026-09-01.md'];
    const state = { ...emptyChatsState(), prunedBefore: '2026-11-25', pruneOwed: owed, chats: Object.fromEntries(FOLDERS.map((name) => [name, chat(name)])) };
    const pages = Object.fromEntries([...FOLDERS.map((name) => `kb/Chats/${name}/_index.md`), ...owed].map((path) => [path, 'as before']));
    const files = createFilesFake({ texts: { ...pages, 'kb/Chats/.sync-state.json': serializeChatsState(state) } });

    await prune(files, []);

    expect(FOLDERS.map((name) => files.written.get(`kb/Chats/${name}/_index.md`) === 'as before')).toEqual([false, false, true]);
  });

  it('are drawn again for each channel that has one', async () => {
    const root = 'kb/Teams/Northwind';
    const team = FOLDERS.reduce(
      (state, name) => withPost(state, name, name, name, { file: `${root}/${name}/2026-12-01/Post.md`, lastModified: '2026-12-01T09:00:00Z', title: 'Post' }),
      emptyTeamState('t1', 'Northwind')
    );
    const owed = [`${root}/One/2026-09-01/Old.md`, `${root}/Two/2026-09-01/Old.md`];
    const pages = Object.fromEntries([...FOLDERS.map((name) => `${root}/${name}/_index.md`), ...owed].map((path) => [path, 'as before']));
    const files = createFilesFake({ texts: { ...pages, [`${root}/.sync-state.json`]: serializeTeamState({ ...team, prunedBefore: '2026-11-25', pruneOwed: owed }) } });

    await prune(files, [{ kind: 'team', id: 't1', name: 'Northwind', lastRun: '', fileCount: 0 }]);

    expect(FOLDERS.map((name) => files.written.get(`${root}/${name}/_index.md`) === 'as before')).toEqual([false, false, true]);
  });
});
