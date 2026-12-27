import { describe, expect, it } from 'bun:test';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { killedAfter } from '../test-helpers/killed-files.ts';
import { WHOLE, run } from '../test-helpers/repair-world.ts';
import type { World } from '../test-helpers/repair-world.ts';

const FIRST: World = { text: WHOLE, now: '2026-09-10T10:00:00Z' };
const LATER: World = { text: `${WHOLE}\n\nA new line.`, now: '2026-09-11T10:00:00Z' };

// Another word in each note, so that the loss of one shows.
const writeInEach = (files: FilesFake): ReadonlyArray<string> =>
  [...files.written.keys()]
    .filter((path) => path.endsWith('.md') && !path.endsWith('_sync-report.md'))
    .map((path, at) => {
      const word = `Ask Ben ${at}.`;
      files.written.set(path, `${files.written.get(path) ?? ''}\n${word}\n`);
      return word;
    });

// The run has no record of the notes that it wrote just before it was killed.
describe('words written in the notes of a first copy that was killed', () => {
  it.each([
    ['the mailbox', { mailbox: true }],
    ['a group', { groupId: 'g1' }],
    ['the chats', { chats: true }],
    ['a library', { siteId: 's1', driveIds: ['d1'] }],
  ])('stand in the copy after the next run, whichever write of %s was the last', async (_, ask) => {
    const whole = createFilesFake();
    const counting = killedAfter(whole, Infinity);
    await run({ ...whole, ...counting.files }, { ...ask, command: 'sync' }, FIRST);

    const lost: string[] = [];
    let words = 0;
    for (let last = 1; last < counting.writes(); last += 1) {
      const files = createFilesFake();
      await run({ ...files, ...killedAfter(files, last).files }, { ...ask, command: 'sync' }, FIRST).catch(() => undefined);
      const written = writeInEach(files);
      words += written.length;
      await run(files, { ...ask, command: 'sync' }, LATER);
      const all = [...files.written.values()].join('\n');
      lost.push(...written.filter((word) => !all.includes(word)).map((word) => `killed after write ${last}: ${word}`));
    }

    expect(words).toBeGreaterThan(0);
    expect(lost).toStrictEqual([]);
  });
});
