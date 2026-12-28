import { describe, expect, it } from 'bun:test';
import { pickerView } from '../composition/picker-view.ts';
import { ok } from '../domain/result.ts';
import type { UnnamedCopy } from '../domain/unnamed-copies.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import { createNoteTexts } from './note-texts.ts';
import { leftCopiesLine } from './repairs.ts';
import type { CopiesByCause } from './unnamed-copies.ts';
import { createUpdateWhenStale } from './update-when-stale.ts';
import { createWordGuard } from './word-guard.ts';
import type { WordGuard } from './word-guard.ts';

const DAY = 'kb/_archive/2026-09-10';
const NONE: CopiesByCause = { changed: [], unknown: [], again: [] };

describe('what a run says of the copies that no run before it named', () => {
  it('is one sentence for each cause, and nothing when there are none', () => {
    const line = leftCopiesLine('kb', { ...NONE, changed: [`${DAY}/Chats/a.md`], again: [`${DAY}/Chats/b.md`] });

    expect(line).toMatch(/^Not said before: 1 .*\. 1 note was not as the last run had recorded it/);
    expect(leftCopiesLine('kb', NONE)).toBeUndefined();
  });
});

describe('the record of a run that names the copies of a run before it', () => {
  it('counts the notes, and not a file that is not a note', async () => {
    const files = createFilesFake();
    const prompt = createPromptFake([]);
    await createUpdateWhenStale({
      runSync: async () => ok([]),
      files,
      clock: createClockFake('2026-09-11T07:00:00.000Z'),
      logger: createLoggerFake(),
      prompt,
      view: pickerView,
      kbRoot: 'kb',
      openChangeLog: () => ({ record: async () => ok(undefined), close: async () => undefined }),
      writeProblems: async () => undefined,
      leftCopies: async () => ({ ...NONE, changed: [`${DAY}/Chats/a.md`, 'kb/_archive/2026-09-09/Chats/Plan.docx'], again: [`${DAY}/Chats/b.md`] }),
    })({ command: 'update', driveIds: [], maxBytes: 1, concurrency: 4, dryRun: false });

    expect(JSON.parse(files.written.get('kb/.last-update.json') ?? '{}')).toMatchObject({ changed_notes: { count: 2, folders: ['_archive/2026-09-10'] } });
    expect(prompt.shown.join('\n')).toContain('1 file that is not a note was not as the last run had recorded it');
  });
});

describe('the copy of a note that a run writes down before it takes the place of the note', () => {
  const NOTE = 'kb/Mailbox/threads/t1/a.md';
  const COPY = `${DAY}/Mailbox/threads/t1/a.md`;

  const guarding = (): { readonly words: WordGuard; readonly added: UnnamedCopy[] } => {
    const added: UnnamedCopy[] = [];
    const texts = createNoteTexts({ files: createFilesFake(), kbRoot: 'kb', logger: createLoggerFake(), now: () => 0 });
    const add = async (copy: string, cause: UnnamedCopy['cause']): Promise<void> => {
      added.push({ copy, cause });
    };
    return { words: createWordGuard({ texts, copyOf: async () => ok({ copy: COPY, isNew: true }), unnamed: { add }, kbRoot: 'kb' }), added };
  };

  it('has the cause that no record tells of the note', async () => {
    const { words, added } = guarding();
    await words.keep(NOTE, 'one\n');

    expect(added).toEqual([{ copy: COPY, cause: 'unknown' }]);
  });

  it('has the cause that it was changed, when the note that went aside is not as this run wrote it with the words of a person', async () => {
    const { words, added } = guarding();
    words.holdsWords(NOTE);
    await words.wrote(NOTE, 'one\nAsk Ben.\n');
    await words.wentAside(NOTE, COPY, 'one\nAsk Ben.\nAsk Ann.\n');

    expect([added, words.kept().changed]).toEqual([[{ copy: COPY, cause: 'changed' }], [COPY]]);
  });
});
