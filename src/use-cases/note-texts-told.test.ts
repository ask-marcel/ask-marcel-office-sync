import { describe, expect, it } from 'bun:test';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createNoteTexts } from './note-texts.ts';
import type { NoteTexts } from './note-texts.ts';

const NOTE = 'kb/Mailbox/threads/t1/a.md';
const RECORD = 'kb/Mailbox/.note-texts.json';

const over = (files: FilesFake): NoteTexts => createNoteTexts({ files, kbRoot: 'kb', logger: createLoggerFake(), now: () => 0 });

const told = async (): Promise<FilesFake> => {
  const files = createFilesFake();
  const texts = over(files);
  texts.tell(NOTE, 'mine');
  await texts.settleTold();
  await texts.save();
  return files;
};

describe('a text whose copy a run named', () => {
  it('is known by the next run, and no other text of the note is', async () => {
    const texts = over(await told());

    expect(await texts.isTold(NOTE, 'mine')).toBe(true);
    expect(await texts.isTold(NOTE, 'mine too')).toBe(false);
    expect(await texts.isTold('kb/Mailbox/threads/t1/b.md', 'mine')).toBe(false);
  });

  it('is not known when the run did not come to its end', async () => {
    const files = createFilesFake();
    const texts = over(files);
    texts.tell(NOTE, 'mine');

    expect(await texts.isTold(NOTE, 'mine')).toBe(false);
    await texts.save();
    expect(files.written.has(RECORD)).toBe(false);
  });

  it('is forgotten when the note is written, in the same run too', async () => {
    const files = await told();
    const texts = over(files);
    texts.tell(NOTE, 'mine');
    await texts.wrote(NOTE, 'new');
    await texts.settleTold();
    await texts.save();

    expect(files.written.get(RECORD)).not.toContain('told');
    expect(await over(files).whose(NOTE, 'new')).toBe('own');
  });

  it('is forgotten when the note is gone', async () => {
    const files = await told();
    const texts = over(files);
    await texts.removed(NOTE);
    await texts.save();

    expect(files.written.get(RECORD)).not.toContain('told');
  });

  it('is not kept for a note under the archive', async () => {
    const files = createFilesFake();
    const texts = over(files);
    texts.tell('kb/_archive/2026-09-10/a.md', 'mine');
    await texts.settleTold();
    await texts.save();

    expect(files.written.size).toBe(0);
  });
});
