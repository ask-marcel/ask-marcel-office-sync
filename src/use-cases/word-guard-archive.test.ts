import { describe, expect, it } from 'bun:test';
import { err, ok } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createNoteTexts } from './note-texts.ts';
import type { NoteTexts } from './note-texts.ts';
import { createWordGuard } from './word-guard.ts';
import type { WordGuardDeps } from './word-guard.ts';

const NOTE = 'kb/Mailbox/threads/t1/a.md';
const COPY = 'kb/_archive/2026-09-10/Mailbox/threads/t1/a.md';
const MINE = 'one\nAsk Ben.\n';

const standingOfCopy = async (copyOf: WordGuardDeps['copyOf']): ReturnType<NoteTexts['whose']> => {
  const texts = createNoteTexts({ files: createFilesFake(), kbRoot: 'kb', withArchive: true, logger: createLoggerFake(), now: () => 0 });
  await texts.wrote(NOTE, 'one\n');
  await createWordGuard({ texts, copyOf, kbRoot: 'kb' }).keep(NOTE, MINE);
  return texts.whose(COPY, MINE);
};

describe('the copy of a note in which somebody wrote', () => {
  it('is in the record as changed, also when a run that was stopped made it before', async () => {
    for (const isNew of [true, false]) expect(await standingOfCopy(async () => ok({ copy: COPY, isNew }))).toBe('changed');
  });

  it('is not in the record when the disk refused it', async () => {
    expect(await standingOfCopy(async () => err({ kind: 'write-failed', path: COPY, message: 'full' }))).toBe('unknown');
  });
});
