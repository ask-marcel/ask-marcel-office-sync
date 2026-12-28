import { describe, expect, it } from 'bun:test';
import { err, ok } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createKeptMoves } from './kept-moves.ts';
import type { KeptMoves } from './kept-moves.ts';

const LIST = 'kb/.kept-moves.json';
const A = { from: 'Mailbox/a.md', to: '_archive/kept/Mailbox/a.md' };
const B = { from: 'Mailbox/b.md', to: '_archive/kept/Mailbox/b.md' };

const over = (files: FilesFake, disk: Partial<FilesFake> = {}): KeptMoves =>
  createKeptMoves({
    files: { ...files, ...disk },
    kbRoot: 'kb',
    remove: async (path) => {
      files.written.delete(path);
      return ok(undefined);
    },
  });

describe('the moves of changed files, written down before they are made', () => {
  it('are named by a later run, only the ones that were made', async () => {
    const files = createFilesFake();
    await over(files).plan([A]);
    await over(files).plan([B]);
    files.written.set('kb/_archive/kept/Mailbox/b.md', 'mine');

    expect(await over(files).made()).toEqual([B]);
  });

  it('are forgotten once a run has said where they are, and nothing is deleted when there are none', async () => {
    const files = createFilesFake({ texts: { 'kb/_archive/kept/Mailbox/a.md': 'mine' } });
    const moves = over(files);
    await moves.named();
    await moves.plan([A]);
    expect(await moves.made()).toEqual([A]);
    await moves.named();

    expect(await moves.made()).toStrictEqual([]);
    expect(files.written.has(LIST)).toBe(false);
  });

  it('are refused when they cannot be written down, or when the list before them does not read', async () => {
    const files = createFilesFake({ texts: { 'kb/_archive/kept/Mailbox/a.md': 'mine' } });
    const full = err({ kind: 'write-failed', path: LIST, message: 'full' } as const);
    const held = err({ kind: 'read-failed', path: LIST, message: 'held open' } as const);
    const refused = over(files, { writeText: async () => full });

    expect(await refused.plan([A])).toEqual(full);
    expect(await refused.made()).toStrictEqual([]);
    const unread = over(files, { readText: async () => held });
    expect([await unread.plan([A]), await unread.made()]).toEqual([held, []]);
    await unread.named();
    expect(files.written.has(LIST)).toBe(false);
  });

  it('stay on the list when it does not delete', async () => {
    const files = createFilesFake({ texts: { 'kb/_archive/kept/Mailbox/a.md': 'mine' } });
    const moves = createKeptMoves({ files, kbRoot: 'kb', remove: async (path) => err({ kind: 'write-failed', path, message: 'held open' }) });
    await moves.plan([A]);
    await moves.named();
    expect(await moves.made()).toEqual([A]);
  });

  it('are none in a damaged list, and none that is no move', async () => {
    for (const text of ['', '{', 'null', '3', '{"version":1}', '{"moves":[null,3,{"from":"a"},{"to":"b"},{"from":1,"to":"b"}]}']) {
      const files = createFilesFake({ texts: { [LIST]: text, 'kb/b': 'mine' } });
      expect(await over(files).made()).toStrictEqual([]);
    }
  });

  it('are one entry for one place, also when a stopped run chose it before', async () => {
    const files = createFilesFake({ texts: { 'kb/_archive/kept/Mailbox/a.md': 'mine' } });
    await over(files).plan([A, B]);
    const moves = over(files);
    await moves.plan([A]);
    expect(await moves.made()).toEqual([A]);
    expect(JSON.parse(files.written.get(LIST) ?? '{}')).toEqual({ version: 1, moves: [B, A] });
  });

  it('are read from the disk one time, and nothing is deleted when there is no list', async () => {
    const files = createFilesFake();
    const asked: string[] = [];
    const moves = createKeptMoves({
      files: {
        ...files,
        readText: async (path) => {
          asked.push('read');
          return files.readText(path);
        },
      },
      kbRoot: 'kb',
      remove: async () => {
        asked.push('remove');
        return ok(undefined);
      },
    });
    await moves.named();
    await moves.made();
    expect(asked).toEqual(['read']);
    await moves.plan([A]);
    await moves.named();
    await moves.plan([B]);
    expect(JSON.parse(files.written.get(LIST) ?? '{}')).toEqual({ version: 1, moves: [B] });
  });
});
