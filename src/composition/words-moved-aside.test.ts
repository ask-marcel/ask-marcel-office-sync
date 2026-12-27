import { describe, expect, it } from 'bun:test';
import type { Files } from '../use-cases/ports/files.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { TWINS, choose, updateSaying, wholeCopy } from '../test-helpers/whole-copy-world.ts';

const RECORD = '/.note-texts.json';
const isNote = (path: string): boolean => path.endsWith('.md') && !path.includes('/_archive/') && !(path.split('/').at(-1) ?? '').startsWith('_');

const everyKind = async (): Promise<FilesFake> => {
  const files = await wholeCopy();
  for (const { second } of TWINS) await choose(files, second, '2026-09-10T11:00:00Z');
  return files;
};

const update = async (files: Files, day: string): ReturnType<typeof updateSaying> => updateSaying(files, { edited: `2026-09-${day}T08:00:00Z` }, `2026-09-${day}T10:00:00Z`);

const changedNotes = (files: FilesFake): unknown => (JSON.parse(files.written.get('kb/.last-update.json') ?? '{}') as Partial<Record<string, unknown>>)['changed_notes'];

const todoNote = (files: FilesFake): string => [...files.written.keys()].find((path) => isNote(path) && path.startsWith('kb/To Do/') && path.endsWith('/Other.md')) ?? '';

const writeIn = (files: FilesFake, path: string, word = 'Ask Ben.'): string => {
  const text = `${files.written.get(path) ?? ''}\n${word}\n`;
  files.written.set(path, text);
  return text;
};

describe('a note that goes to the archive before the new one is written', () => {
  it('is named as one in which somebody may have written, for each kind of source, in the run that moved it and in no other', async () => {
    const [files, good] = [await everyKind(), await everyKind()];
    await update(good, '11');
    const next = [...good.written.keys()].filter(isNote).filter((path) => files.written.get(path) !== good.written.get(path));
    for (const path of next) writeIn(files, path);
    await update(files, '11');

    expect(next.length).toBeGreaterThan(6);
    expect(changedNotes(files)).toEqual({ count: next.length, folders: ['_archive/2026-09-11'] });
    for (const path of next) expect(files.written.get(path.replace('kb/', 'kb/_archive/2026-09-11/'))).toContain('Ask Ben.');

    await update(files, '12');
    expect(changedNotes(files)).toBeUndefined();
  });

  it('is not named when nobody wrote in it', async () => {
    const files = await everyKind();
    const { shown } = await update(files, '11');

    expect(files.written.has(todoNote(files).replace('kb/', 'kb/_archive/2026-09-11/'))).toBe(true);
    expect(changedNotes(files)).toBeUndefined();
    expect(shown).not.toContain('somebody');
  });

  it('is told as one that no record knows when there is no record of its text', async () => {
    const files = await everyKind();
    for (const path of [...files.written.keys()].filter((one) => one.startsWith('kb/To Do/') && one.endsWith(RECORD))) files.written.delete(path);
    writeIn(files, todoNote(files));
    const { shown } = await update(files, '11');

    expect(changedNotes(files)).toBeUndefined();
    expect(shown).toContain('since no record says whether somebody had written there');
  });

  it('is not told as one that made room when its item is gone at the source, no record knows its text and nothing took its place', async () => {
    const files = await everyKind();
    // Only this note has no record. The page that lists the tasks has one, since it is written again.
    for (const [path, text] of files.written)
      if (path.startsWith('kb/To Do/') && path.endsWith(RECORD))
        files.written.set(path, JSON.stringify(JSON.parse(text, (key, value: unknown) => (key.endsWith('Other.md') ? undefined : value))));
    const path = todoNote(files);
    const { shown } = await updateSaying(files, { noTasks: true }, '2026-09-11T10:00:00Z');

    expect(files.written.has(path)).toBe(false);
    expect(files.written.has(path.replace('kb/', 'kb/_archive/2026-09-11/'))).toBe(true);
    expect(shown).not.toContain('took its place');
  });

  it('is not named while it comes back, since the disk refuses the new one, and is named one time when the new one is there', async () => {
    const files = await everyKind();
    const path = todoNote(files);
    const own = writeIn(files, path);
    const held: Files = {
      ...files,
      writeText: async (to, text) => (to === path ? { ok: false, error: { kind: 'write-failed', path: to, message: 'the disk is full' } } : files.writeText(to, text)),
    };
    await update(held, '11');
    expect(files.written.get(path)).toBe(own);
    expect(changedNotes(files)).toBeUndefined();

    await update(files, '12');
    expect(changedNotes(files)).toEqual({ count: 1, folders: ['_archive/2026-09-12'] });
  });

  it('is named by the next run when a run was killed after it had moved', async () => {
    const files = await everyKind();
    const path = todoNote(files);
    const own = writeIn(files, path);
    files.written.delete(path);
    files.written.set(path.replace('kb/', 'kb/_archive/2026-09-11/'), own);
    await update(files, '11');

    expect(changedNotes(files)).toEqual({ count: 1, folders: ['_archive/2026-09-11'] });
  });
});
