// What a prune of the wired program does with the old copies in `_archive/`.
import { describe, expect, it } from 'bun:test';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { prune } from '../test-helpers/prune-world.ts';
import { choose, updateSaying, wholeCopy } from '../test-helpers/whole-copy-world.ts';
import { EXIT_DONE } from './exit-code.ts';

const RECORD = 'kb/.note-texts.json';
const DAY = 'kb/_archive/2026-09-12';
const isTask = (path: string): boolean => path.endsWith('/Other.md') && path.includes('/To Do/');

const pathOf = (files: FilesFake): string => [...files.written.keys()].find(isTask) ?? '';
const archived = (files: FilesFake): ReadonlyArray<string> => [...files.written.keys()].filter((path) => path.startsWith('kb/_archive/'));

// A task that is deleted at Microsoft, so its note goes to the archive as it was.
const withDeleted = async (words: string): Promise<{ readonly files: FilesFake; readonly copy: string; readonly held: string }> => {
  const files = await wholeCopy();
  await choose(files, { todoListId: 'l2' });
  const note = pathOf(files);
  const held = `${files.written.get(note) ?? ''}${words}`;
  files.written.set(note, held);
  await updateSaying(files, { noTasks: true }, '2026-09-12T10:00:00Z');
  return { files, copy: note.replace('kb/', `${DAY}/`), held };
};

describe('a prune of an old copy in the archive', () => {
  it('deletes a note that went there as the tool had written it, with its day folder and its line in the record', async () => {
    const { files, copy } = await withDeleted('');
    expect(archived(files)).toEqual([copy]);
    expect(files.written.get(RECORD)).toContain('/Other.md');
    const { shown } = await prune(files);

    expect(archived(files)).toStrictEqual([]);
    expect(files.written.get(RECORD)).not.toContain('Other.md');
    expect(shown).toContain('_archive: 1 pruned, 0 kept by a rule');
  });

  it('keeps one in which somebody wrote, says so, and does it again the next time', async () => {
    const { files, copy, held } = await withDeleted('\nAsk Ben.\n');
    for (const time of ['first', 'second']) {
      const { exit, shown } = await prune(files);
      expect([time, exit, files.written.get(copy)]).toEqual([time, EXIT_DONE, held]);
      expect(shown).toContain('_archive: 0 pruned, 0 kept by a rule, 0 bytes freed, 1 changed by hand and kept (');
    }
  });

  it('keeps one of which no record tells, as a copy of an earlier version is', async () => {
    const { files, copy, held } = await withDeleted('');
    files.written.delete(RECORD);
    const { shown } = await prune(files);

    expect(files.written.get(copy)).toBe(held);
    expect(shown).toContain('_archive: 0 pruned, 0 kept by a rule, 0 bytes freed, 1 kept since nobody knows whether somebody wrote in them (');
  });

  it('judges each copy of a day folder by itself, and names each of them in a dry run', async () => {
    const { files, copy } = await withDeleted('');
    const other = `${DAY}/Mailbox/threads/t1/a.md`;
    files.written.set(other, 'Nobody knows.');
    const { shown } = await prune(files, { dryRun: true });
    expect(shown).toContain(`  prune  ${copy.slice(3)} (moved aside on 2026-09-12)`);
    expect(shown).toContain(`  keep   ${other.slice(3)} (nobody knows whether somebody wrote in it)`);
    expect(files.written.has(copy)).toBe(true);
    await prune(files);

    expect(archived(files)).toEqual([other]);
  });

  it('leaves a day folder of the keep list whole, also when its copies are judged one by one', async () => {
    const { files, copy } = await withDeleted('');
    const other = `${DAY}/Mailbox/threads/t1/a.md`;
    files.written.set(other, 'Nobody knows.');
    const { shown } = await prune(files, { keepList: ['archive\t_archive\t2026-09-12'] });

    expect(archived(files)).toEqual([copy, other]);
    expect(shown).toContain('_archive: 0 pruned, 2 kept by a rule, 0 bytes freed');
  });

  it('does in a dry run not count on a note that the prune deletes before it looks at the archive', async () => {
    const files = await wholeCopy();
    const note = [...files.written.keys()].find((path) => path.startsWith('kb/Mailbox/threads/')) ?? '';
    files.written.set(note.replace('kb/', `${DAY}/`), files.written.get(note) ?? '');
    const line = /^_archive: 0 .* 1 kept since nobody knows whether somebody wrote in them/m;

    expect((await prune(files, { dryRun: true })).shown).toMatch(line);
    expect((await prune(files)).shown).toMatch(line);
  });

  it('does not look at a day folder that is not old', async () => {
    const files = await wholeCopy();
    files.written.set('kb/_archive/2026-12-01/a.md', 'Nobody knows.');
    const { shown } = await prune(files, { dryRun: true });

    expect(shown).toContain('_archive: 0 to prune, 0 kept by a rule, 0 bytes to free\n');
  });
});
