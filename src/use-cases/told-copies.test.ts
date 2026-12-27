import { describe, expect, it } from 'bun:test';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createNoteTexts } from './note-texts.ts';
import type { NoteTexts } from './note-texts.ts';
import { createOldCopies } from './old-copies.ts';
import type { Files, FilesError } from './ports/files.ts';
import { createRepairs } from './repairs.ts';
import type { Repairs } from './repairs.ts';
import { withSteadyWrites } from './steady-files.ts';
import { createWordGuard } from './word-guard.ts';
import type { WordGuard } from './word-guard.ts';

const NOTE = 'kb/Mailbox/threads/t1/a.md';
const COPY = 'kb/_archive/2026-09-10/Mailbox/threads/t1/a.md';
const RECORD = 'kb/Mailbox/.note-texts.json';
const [MINE, NEW] = ['# A\n\nOld line.\n\nMy own words.\n', '# A\n\nOld line.\n\nNew line.\n'];

type Run = { readonly files: Files; readonly words: WordGuard; readonly repairs: Repairs; readonly texts: NoteTexts };

const runOver = (disk: Files): Run => {
  const [clock, repairs] = [createClockFake('2026-09-10T10:00:00Z'), createRepairs()];
  const texts = createNoteTexts({ files: disk, kbRoot: 'kb', logger: createLoggerFake(), now: () => 0 });
  const words = createWordGuard({ texts, copyOf: createOldCopies({ files: disk, clock, kbRoot: 'kb', repairs }), kbRoot: 'kb' });
  return { words, repairs, texts, files: withSteadyWrites(disk, { clock, kbRoot: 'kb', repairs, words }) };
};

const refusal = (path: string): { readonly ok: false; readonly error: FilesError } => ({ ok: false, error: { kind: 'write-failed', path, message: 'held open' } });

// The disk keeps the note as it is, and takes each other file.
const holdingNote = (disk: FilesFake): Files => ({ ...disk, writeText: async (path, text) => (path === NOTE ? refusal(path) : disk.writeText(path, text)) });

// A repair that wants to write the note, or any other write, in a run that comes to its end or not. The copies that it names.
const repair = async (disk: Files, isEnded: boolean, isRepair = true): Promise<ReadonlyArray<string>> => {
  const { files, words, repairs, texts } = runOver(disk);
  if (isRepair) repairs.name([NOTE]);
  await files.writeText(NOTE, NEW);
  if (isEnded) {
    words.told();
    await texts.settleTold();
  }
  await texts.save();
  return isRepair ? repairs.copies() : words.kept().unknown;
};

describe('the copy of a note that the disk does not let a repair write', () => {
  it('is named by one run that comes to its end, and not by the next ones', async () => {
    const disk = createFilesFake({ texts: { [NOTE]: MINE } });

    expect([await repair(holdingNote(disk), true), await repair(holdingNote(disk), true)]).toEqual([[COPY], []]);
    expect(disk.written.get(NOTE)).toBe(MINE);
  });

  it('is named again when somebody deleted it, since another one is made then', async () => {
    for (const isRepair of [true, false]) {
      const disk = createFilesFake({ texts: { [NOTE]: MINE } });
      await repair(holdingNote(disk), true, isRepair);
      disk.written.delete(COPY);

      expect(await repair(holdingNote(disk), true, isRepair)).toEqual([COPY]);
      expect(disk.written.get(COPY)).toBe(MINE);
    }
  });

  it('is named again after a run that was stopped', async () => {
    const disk = createFilesFake({ texts: { [NOTE]: MINE } });

    expect([await repair(holdingNote(disk), false), await repair(holdingNote(disk), false)]).toEqual([[COPY], [COPY]]);
  });
});

describe('the record of the named copies', () => {
  it('is not saved again when the next run names the same one, and is when it names another text', async () => {
    const disk = createFilesFake({ texts: { [NOTE]: MINE } });
    const settle = async (text: string): Promise<void> => {
      const { texts } = runOver(disk);
      texts.tell(NOTE, text);
      await texts.settleTold();
      await texts.save();
    };
    await settle(MINE);
    await settle(MINE);
    expect(disk.writeLog).toEqual([RECORD]);
    await settle(NEW);
    expect(disk.writeLog).toEqual([RECORD, RECORD]);
  });

  it('is saved with no word of it when the note is written with the text that the record holds already', async () => {
    const disk = createFilesFake();
    const first = runOver(disk);
    await first.texts.wrote(NOTE, NEW);
    first.texts.tell(NOTE, MINE);
    await first.texts.settleTold();
    await first.texts.save();
    expect(disk.written.get(RECORD)).toContain('told');
    const next = runOver(disk);
    await next.texts.wrote(NOTE, NEW);
    await next.texts.save();

    expect(disk.written.get(RECORD)).not.toContain('told');
  });
});

describe('a note that the disk does not move', () => {
  it('keeps its record, so the next run copies nothing when it writes over it', async () => {
    const disk = createFilesFake();
    const { files, texts } = runOver({ ...disk, move: async (from) => refusal(from) });
    await files.writeText(NOTE, NEW);
    expect((await files.move(NOTE, COPY)).ok).toBe(false);
    await texts.save();
    await runOver(disk).files.writeText(NOTE, '# A\n');

    expect([disk.written.get(NOTE), disk.written.has(COPY)]).toEqual(['# A\n', false]);
  });
});

describe('a note that went to the archive in a run before', () => {
  it('is named when it is there, and not when it is gone from there too', async () => {
    for (const isThere of [true, false]) {
      const disk = createFilesFake({ texts: isThere ? { [COPY]: MINE } : {} });
      const { files, words } = runOver(disk);
      await files.wentAside?.(NOTE, COPY);
      await files.writeText(NOTE, NEW);

      expect(words.kept()).toEqual({ changed: [], unknown: isThere ? [COPY] : [] });
    }
  });
});

describe('a note that a run moves', () => {
  const [OTHER, THERE] = ['kb/Mailbox/threads/t1/b.md', 'kb/_archive/2026-09-10/Mailbox/threads/t1/b.md'];

  it('is a copy only in the archive, and only when it is a note', async () => {
    const [table, moved] = ['kb/Mailbox/_meta/a.jsonl', 'kb/Mailbox/threads/t2/a.md'];
    const { files, words } = runOver(createFilesFake({ texts: { [NOTE]: MINE, [table]: MINE } }));
    await files.move(NOTE, moved);
    await files.writeText(NOTE, NEW);
    await words.wentAside(table, 'kb/_archive/2026-09-10/Mailbox/_meta/a.jsonl', MINE);
    await words.wrote(table, NEW);

    expect(words.kept()).toEqual({ changed: [], unknown: [] });
  });

  it('is no copy when it has the last text of this tool, and is one at once when a person changed that', async () => {
    const disk = createFilesFake();
    const first = runOver(disk);
    for (const path of [NOTE, OTHER]) await first.files.writeText(path, NEW);
    await first.texts.save();
    disk.written.set(OTHER, MINE);
    const { files, words } = runOver(disk);
    await files.move(NOTE, COPY);
    await files.move(OTHER, THERE);

    expect(words.kept()).toEqual({ changed: [THERE], unknown: [] });
    await files.writeText(NOTE, '# A\n');
    expect(words.kept()).toEqual({ changed: [THERE], unknown: [] });
  });

  it('is no copy any more when it comes back, and each other one still is', async () => {
    const disk = createFilesFake({ texts: { [NOTE]: MINE, [OTHER]: MINE } });
    const { files, words } = runOver(disk);
    await files.move(NOTE, COPY);
    await files.move(OTHER, THERE);
    await files.writeText(OTHER, NEW);
    await files.move(COPY, NOTE);
    await words.wrote(NOTE, NEW);
    expect(words.kept()).toEqual({ changed: [], unknown: [THERE] });

    await files.move(THERE, 'kb/Mailbox/threads/t2/b.md');
    expect(words.kept()).toEqual({ changed: [], unknown: [] });
  });

  it('stays the one that waits for a new text when another one comes back', async () => {
    const { files, words } = runOver(createFilesFake({ texts: { [NOTE]: MINE, [OTHER]: MINE } }));
    await files.move(NOTE, COPY);
    await files.move(OTHER, THERE);
    await files.move(COPY, NOTE);
    await files.writeText(OTHER, NEW);
    await files.writeText(OTHER, '# A\n');

    expect(words.kept()).toEqual({ changed: [], unknown: [THERE] });
  });
});
