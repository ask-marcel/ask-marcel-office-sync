import { describe, expect, it } from 'bun:test';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createNoteTexts } from './note-texts.ts';
import type { NoteTexts } from './note-texts.ts';

const NOTE = 'kb/Mailbox/threads/t1/a.md';
const COPY = 'kb/_archive/2026-09-10/Mailbox/threads/t1/a.md';
const RECORD = 'kb/.note-texts.json';

const over = (files: FilesFake, withArchive = true): NoteTexts => createNoteTexts({ files, kbRoot: 'kb', withArchive, logger: createLoggerFake(), now: () => 0 });

const having = async (files: FilesFake): Promise<NoteTexts> => {
  const texts = over(files);
  await texts.wrote(NOTE, 'one\n');
  return texts;
};

describe('the record of the copies in the archive', () => {
  it('names a note that goes there by the last text of the tool, for a later run too', async () => {
    const files = createFilesFake();
    const texts = await having(files);
    await texts.moved(NOTE, COPY);
    await texts.save();

    expect([await over(files).whose(COPY, 'one\n'), await over(files).whose(COPY, 'one\nAsk Ben.\n')]).toEqual(['own', 'changed']);
    expect(JSON.parse(files.written.get(RECORD) ?? '')).toMatchObject({ texts: { '_archive/2026-09-10/Mailbox/threads/t1/a.md': expect.any(String) } });
  });

  it('names a copy that was made before another text took the place of the note, and the note keeps its own line', async () => {
    const texts = await having(createFilesFake());
    await texts.copied(NOTE, COPY);

    expect([await texts.whose(COPY, 'mine'), await texts.whose(NOTE, 'one\n')]).toEqual(['changed', 'own']);
  });

  it('says nothing of a copy of a note that it does not know', async () => {
    const files = createFilesFake();
    const texts = over(files);
    await texts.copied(NOTE, COPY);
    await texts.moved(NOTE, COPY);
    await texts.save();

    expect(await texts.whose(COPY, 'mine')).toBe('unknown');
    expect(files.written.size).toBe(0);
  });

  it('gives the text back with a note that comes back, and forgets a copy that was deleted', async () => {
    const files = createFilesFake();
    const texts = await having(files);
    await texts.moved(NOTE, COPY);
    await texts.moved(COPY, NOTE);
    await texts.save();
    expect([await over(files).whose(NOTE, 'one\n'), await over(files).whose(COPY, 'one\n')]).toEqual(['own', 'unknown']);

    await texts.moved(NOTE, COPY);
    await texts.removed(COPY);
    await texts.save();
    expect(await over(files).whose(COPY, 'one\n')).toBe('unknown');
  });

  it('never tells of a copy, and is not recorded when nobody asks for it', async () => {
    const files = createFilesFake();
    const [with_, without] = [over(files), over(files, false)];
    with_.tell(COPY, 'mine');
    await with_.settleTold();
    await without.wrote(NOTE, 'one\n');
    await without.copied(NOTE, COPY);
    await without.moved(NOTE, COPY);
    await without.save();

    expect(await with_.isTold(COPY, 'mine')).toBe(false);
    expect(await without.whose(COPY, 'one\n')).toBe('unknown');
    expect(files.written.has(RECORD)).toBe(false);
  });
});
