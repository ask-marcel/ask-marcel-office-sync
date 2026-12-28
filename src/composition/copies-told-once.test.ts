import { describe, expect, it } from 'bun:test';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { FOLDERS, message, run } from '../test-helpers/repair-world.ts';
import type { World } from '../test-helpers/repair-world.ts';
import { createSlowClock } from '../test-helpers/slow-clock.ts';

const MAILBOX = { mailbox: true } as const;

// The mail as it is on that day: each day changes its date and brings a reply, so its note and the cards of its files are written again.
const worldOn = (day: string): World => {
  const mail = { ...message, received: `2026-09-${day}T09:00:00Z` };
  const reply = { ...mail, id: `m${day}`, hasAttachments: false };
  return { text: 'Yes.', now: `2026-09-${day}T10:00:00Z`, mail: { conversations: { c1: [mail, reply] }, pages: [{ messages: [reply], skipped: 0, deltaLink: `cursor ${day}` }] } };
};

const refusing = (files: FilesFake, isRefused: (path: string) => boolean): FilesFake => ({
  ...files,
  writeText: async (path, text) => (isRefused(path) ? { ok: false, error: { kind: 'write-failed', path, message: 'EPERM' } } : files.writeText(path, text)),
});

const noteOf = (files: FilesFake): string => [...files.written.keys()].find((path) => /^kb\/Mailbox\/threads\/[^/]+\/[^/]+\.md$/.test(path)) ?? '';

const copied = (files: FilesFake): ReadonlyArray<string> => [...files.written.keys()].filter((path) => path.startsWith('kb/_archive/') && path.endsWith('.md'));

const changedNotes = (files: FilesFake): unknown => (JSON.parse(files.written.get('kb/.last-update.json') ?? '{}') as Partial<Record<string, unknown>>)['changed_notes'];

const madeCopy = async (): Promise<{ readonly files: FilesFake; readonly note: string }> => {
  const files = createFilesFake(FOLDERS);
  await run(files, { ...MAILBOX, command: 'sync' }, worldOn('08'));
  return { files, note: noteOf(files) };
};

const FULL_COUNT = (day: string): unknown => ({ count: 1, folders: [`_archive/2026-09-${day}`] });

describe('a mail whose note the disk refuses on each day', () => {
  it('has no copy of the card of its saved mail, which nobody changed, and says nothing of somebody', async () => {
    const { files, note } = await madeCopy();
    const card = [...files.written.keys()].find((path) => path.endsWith('/_attachments/Saved.eml.md')) ?? '';
    for (const day of ['09', '10', '11']) {
      const before = files.written.get(card);
      const shown = await run(
        refusing(files, (path) => path === note),
        MAILBOX,
        worldOn(day)
      );
      expect(files.written.get(card)).not.toBe(before);
      expect([copied(files), changedNotes(files), shown.includes('somebody')]).toEqual([[], undefined, false]);
    }
    await run(files, MAILBOX, worldOn('12'));
    expect([copied(files), changedNotes(files)]).toEqual([[], undefined]);
  });

  it('is copied and named one time for each text that somebody wrote, and is written over when the disk takes it', async () => {
    const { files, note } = await madeCopy();
    const held = refusing(files, (path) => path === note);
    const text = files.written.get(note) ?? '';
    files.written.set(note, `${text}\nAsk Ben\n`);
    await run(held, MAILBOX, worldOn('09'));
    expect(changedNotes(files)).toEqual(FULL_COUNT('09'));
    const second = await run(held, MAILBOX, worldOn('10'));
    expect([changedNotes(files), copied(files).length, second.includes('somebody')]).toEqual([undefined, 1, false]);

    files.written.set(note, `${text}\nAsk Ben and Jane\n`);
    await run(held, MAILBOX, worldOn('11'));
    expect(changedNotes(files)).toEqual(FULL_COUNT('11'));
    await run(files, MAILBOX, worldOn('12'));

    expect(changedNotes(files)).toBeUndefined();
    expect(files.written.get(note)).not.toContain('Ask Ben');
    expect(copied(files).map((path) => files.written.get(path))).toEqual([`${text}\nAsk Ben\n`, `${text}\nAsk Ben and Jane\n`]);
  });

  it('is named by the next run when its source had to stop, since the record of the run does not name it then', async () => {
    const { files, note } = await madeCopy();
    files.written.set(note, `${files.written.get(note) ?? ''}\nAsk Ben\n`);
    await run(
      refusing(files, (path) => path === note || (path === 'kb/Mailbox/.sync-state.json' && copied(files).length > 0)),
      MAILBOX,
      worldOn('09')
    );
    expect([changedNotes(files), copied(files).length]).toEqual([undefined, 1]);
    await run(
      refusing(files, (path) => path === note),
      MAILBOX,
      worldOn('10')
    );

    expect(changedNotes(files)).toEqual(FULL_COUNT('09'));
  });

  // A slow disk lets a save wait to the end of the source, and there it is refused.
  it('is named by the next run when the last save of its source is refused', async () => {
    const { files, note } = await madeCopy();
    files.written.set(note, `${files.written.get(note) ?? ''}\nAsk Ben\n`);
    const isRefused = (path: string): boolean => path === note || (path === 'kb/Mailbox/.sync-state.json' && copied(files).length > 0);
    const shown = await run(refusing(files, isRefused), MAILBOX, { ...worldOn('09'), saveClock: createSlowClock() });
    expect([shown.includes('Mailbox: failed at saveState'), changedNotes(files), copied(files).length]).toEqual([true, undefined, 1]);
    const held = refusing(files, (path) => path === note);
    await run(held, MAILBOX, worldOn('10'));
    expect(changedNotes(files)).toEqual(FULL_COUNT('09'));

    await run(held, MAILBOX, worldOn('11'));
    expect([changedNotes(files), copied(files).length]).toEqual([undefined, 1]);
  });

  it('is named by the next run when the one that copied it did not end', async () => {
    const { files, note } = await madeCopy();
    files.written.set(note, `${files.written.get(note) ?? ''}\nAsk Ben\n`);
    const isPart = (path: string): boolean => path === note || path === 'kb/.last-update.json';
    await run(refusing(files, isPart), MAILBOX, worldOn('09'));
    await run(
      refusing(files, (path) => path === note),
      MAILBOX,
      worldOn('10')
    );

    expect(changedNotes(files)).toEqual(FULL_COUNT('09'));
    expect(copied(files)).toHaveLength(1);
  });
});
