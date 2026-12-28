// `prune --delete-unknown` of the wired program, over a copy of which every record of the texts is lost.
import { describe, expect, it } from 'bun:test';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { prune } from '../test-helpers/prune-world.ts';
import { wholeCopy } from '../test-helpers/whole-copy-world.ts';
import { EXIT_DONE } from './exit-code.ts';

const threads = (files: FilesFake): ReadonlyArray<string> => [...files.written.keys()].filter((path) => path.startsWith('kb/Mailbox/threads/') && path.endsWith('.md'));

const withNoRecord = async (): Promise<FilesFake> => {
  const files = await wholeCopy();
  for (const path of [...files.written.keys()]) if (path.endsWith('/.note-texts.json')) files.written.delete(path);
  return files;
};

describe('the old notes of which no record tells', () => {
  it('stay until the person asks to delete them, and then go', async () => {
    const files = await withNoRecord();
    const before = threads(files);
    expect(before.length).toBeGreaterThan(0);
    const kept = await prune(files);
    expect(threads(files)).toEqual(before);
    expect(kept.shown).toContain('kept since nobody knows whether somebody wrote in them');
    expect(kept.shown).not.toContain('was deleted too');

    const asked = await prune(files, { deleteUnknown: true });
    expect([asked.exit, threads(files)]).toEqual([EXIT_DONE, []]);
    expect(asked.shown).toMatch(/^Mailbox: 1 pruned, .* freed, with 1 of which nobody knows whether somebody wrote in them \(/m);
    expect(asked.shown).toContain('Of the notes that nobody knew about, what you had written into them was deleted too.');
  });

  it('are named by the dry run, which deletes nothing', async () => {
    const files = await withNoRecord();
    const before = [...files.written.keys()];
    const { shown } = await prune(files, { deleteUnknown: true, dryRun: true });

    expect([...files.written.keys()]).toEqual(before);
    expect(shown).toMatch(/^ {2}prune {2}Mailbox\/threads\/.*; nobody knows whether somebody wrote in it\)$/m);
    expect(shown).toContain('what you wrote into them would be deleted too.');
  });

  it('go without a note that somebody changed, which is moved as ever', async () => {
    const files = await wholeCopy();
    const [note = ''] = threads(files);
    const mine = `${files.written.get(note) ?? ''}\nAsk Ben.\n`;
    files.written.set(note, mine);
    await prune(files, { deleteUnknown: true });

    expect(files.written.has(note)).toBe(false);
    expect(files.written.get(note.replace('kb/', 'kb/_archive/kept/'))).toBe(mine);
  });
});
