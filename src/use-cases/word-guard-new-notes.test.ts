import { describe, expect, it } from 'bun:test';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createNoteTexts } from './note-texts.ts';
import { createOldCopies } from './old-copies.ts';
import { createRepairs } from './repairs.ts';
import { createWordGuard } from './word-guard.ts';

const NOTE = 'kb/People/Ben.md';

describe('whether the next text of a note can hold words of a person', () => {
  it('is so for one that was read with such words, and for one that gets them from another note', async () => {
    const files = createFilesFake();
    const texts = createNoteTexts({ files, kbRoot: 'kb', logger: createLoggerFake(), now: () => 0 });
    const words = createWordGuard({ texts, copyOf: createOldCopies({ files, clock: createClockFake(), kbRoot: 'kb', repairs: createRepairs() }), kbRoot: 'kb' });
    await texts.wrote(NOTE, 'own');
    await texts.wrote('kb/People/Zoe.md', 'own');
    await words.saw(NOTE, 'own and mine');
    await words.saw('kb/People/Zoe.md', 'own');
    words.holdsWords('kb/People/Ann.md');

    expect([NOTE, 'kb/People/Ann.md', 'kb/People/Zoe.md', 'kb/People/New.md'].map(words.canHoldWords)).toEqual([true, true, false, false]);
  });
});
