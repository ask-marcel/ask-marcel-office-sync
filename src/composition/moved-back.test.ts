import { describe, expect, it } from 'bun:test';
import type { CalendarEvent } from '../domain/calendar-event.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createCalendarReaderFake } from '../test-helpers/calendar-reader-fake.ts';
import { createChatReaderFake } from '../test-helpers/chat-reader-fake.ts';
import { copyOf, killedAfter } from '../test-helpers/killed-files.ts';
import { ASKED, archivedIn, emptyDisk, linesOf, notesIn, pruneOn, runOn, strayIn } from '../test-helpers/left-notes-world.ts';
import type { EVERY, Turn } from '../test-helpers/left-notes-world.ts';
import { createNotebookReaderFake } from '../test-helpers/notebook-reader-fake.ts';
import { createPlanReaderFake } from '../test-helpers/plan-reader-fake.ts';
import { withFolders } from '../test-helpers/whole-copy-world.ts';

// Many runs in one test: a busy computer takes longer for them than the 5 seconds that a test has.
const LONG = 60_000;

const BEFORE: Turn = { day: '2026-09-10' };
const BETWEEN: Readonly<Record<string, Turn>> = { 'another name': { day: '2026-09-11', end: ' new' }, 'no item': { day: '2026-09-11', isGone: true } };

const killedAnywhere = async (first: FilesFake, turn: Turn, asked: typeof EVERY, check: (disk: FilesFake, most: number) => Promise<void>): Promise<number> => {
  for (let most = 1; most < 120; most += 1) {
    const disk = withFolders(copyOf(first));
    const isKilled = await runOn(disk, turn, asked, killedAfter(disk, most).files).then(
      () => false,
      () => true
    );
    if (!isKilled) return most - 1;
    await check(disk, most);
  }
  throw new Error('killed every time');
};

const firstCopy = async (asked: typeof EVERY): Promise<FilesFake> => {
  const disk = emptyDisk();
  await runOn(disk, BEFORE, asked);
  return disk;
};

describe('a run that was killed after it moved a note aside, and the item is as it was before', () => {
  for (const [source, asked] of Object.entries(ASKED))
    for (const [name, turn] of Object.entries(BETWEEN))
      it(
        `has each note of the ${source} in its place again after ${name}`,
        async () => {
          const first = await firstCopy(asked);
          const notes = notesIn(first);
          const kills = await killedAnywhere(first, turn, asked, async (disk, most) => {
            // The mailbox first ends the work of the run before.
            for (let at = source === 'mailbox' ? 0 : 1; at < 2; at += 1) await runOn(disk, BEFORE, asked);
            expect({ most, notes: notes.filter((path) => !notesIn(disk).includes(path)), missing: strayIn(disk).missing, lines: linesOf(disk) }).toEqual({
              ...{ most, notes: [], missing: [], lines: [] },
            });
          });
          expect(kills).toBeGreaterThan(2);
        },
        LONG
      );
});

describe('a note that somebody deleted or moved by hand', () => {
  it(
    'stays away until its item changes, in each source',
    async () => {
      for (const [source, asked] of Object.entries(ASKED)) {
        const disk = await firstCopy(asked);
        const notes = notesIn(disk).filter((path) => path.endsWith('.md'));
        for (const path of notes) disk.written.delete(path);
        for (let at = 0; at < 2; at += 1) await runOn(disk, BEFORE, asked);
        expect({ source, back: notes.filter((path) => disk.written.has(path)) }).toEqual({ source, back: [] });
      }
    },
    LONG
  );

  it('stays away too when it had an earlier version under the archive', async () => {
    const asked = ASKED['notebook'] ?? {};
    const disk = await firstCopy(asked);
    await runOn(disk, { day: '2026-09-11', end: ' new' }, asked);
    expect(archivedIn(disk)).toHaveLength(1);
    const [note = ''] = notesIn(disk);
    disk.written.delete(note);
    await runOn(disk, { day: '2026-09-11', end: ' new' }, asked);
    expect(notesIn(disk)).toStrictEqual([]);
  });
});

describe('an old item whose note a stopped run had moved aside', () => {
  const SOURCES = ['notebook', 'team', 'chats', 'group', 'mailbox'] as const;

  it(
    'does not come back after a prune, nor after the next one, with a sync before it or not',
    async () => {
      for (const source of SOURCES) {
        const asked = ASKED[source] ?? {};
        const late: Turn = { ...BEFORE, now: '2026-10-20' };
        for (const isSyncedFirst of [true, false])
          await killedAnywhere(await firstCopy(asked), { day: '2026-09-11', end: ' new' }, asked, async (disk, most) => {
            if (isSyncedFirst) for (let at = 0; at < 2; at += 1) await runOn(disk, late, asked);
            // The first prune keeps a note whose short code the stopped run did not save, since nobody knows then whether it was changed.
            for (let at = 0; at < 2; at += 1) {
              await pruneOn(disk, late, 7);
              const left = notesIn(disk).length;
              for (let run = 0; run < 2; run += 1) await runOn(disk, late, asked);
              expect({ source, most, more: notesIn(disk).length > left, missing: strayIn(disk).missing }).toEqual({ source, most, more: false, missing: [] });
            }
            expect({ source, most, notes: notesIn(disk).filter((path) => !path.includes('/rooms')) }).toEqual({ source, most, notes: [] });
          });
      }
    },
    LONG
  );
});

describe('a meeting whose place another one took when the run was killed two times', () => {
  it(
    'comes back with its own text',
    async () => {
      const asked = ASKED['calendar'] ?? {};
      const NOTE = 'kb/Calendar/2026-09-08/Alpha.md';
      const MADE = '2026-09-08T09:00:00Z';
      const meeting = (id: string): CalendarEvent => ({
        ...{ id, subject: 'Alpha', kind: 'singleInstance', start: MADE, end: MADE, allDay: false, cancelled: false, organizer: undefined, attendees: [], location: '' },
        ...{ joinUrl: '', webLink: '', recurrence: '', response: 'accepted', categories: [], hasAttachments: false, lastModified: MADE, body: `Text of ${id}.` },
      });
      const only = (id: string, gone: string): Turn['readers'] => ({
        calendar: createCalendarReaderFake({
          changes: [
            { id: gone, removed: true },
            { id, removed: false },
          ],
          deltaLink: 'cursor',
          events: { [id]: meeting(id) },
        }),
      });
      const first = emptyDisk();
      await runOn(first, { ...BEFORE, readers: only('e1', 'e2') }, asked);
      let backs = 0;
      await killedAnywhere(first, { day: '2026-09-11', readers: only('e2', 'e1') }, asked, async (once) => {
        await killedAnywhere(once, { day: '2026-09-11', readers: only('e2', 'e1') }, asked, async (disk) => {
          const isAway = !disk.written.has(NOTE);
          await runOn(disk, { day: '2026-09-12', readers: only('e1', 'e2') }, asked);
          if (!isAway) return;
          backs += 1;
          expect(disk.written.get(NOTE)).toContain('Text of e1.');
        });
      });
      expect(backs).toBeGreaterThan(1);
    },
    LONG
  );
});

describe('an item that was about to get the free name of a deleted one when the run was killed', () => {
  // Another item takes that name before the next run, and this one did not change.
  const MADE = '2026-09-08T09:00:00Z';
  const pagesOf = (...ids: ReadonlyArray<string>): Turn['readers'] => ({
    notebook: createNotebookReaderFake({
      notebooks: [{ id: 'nb', name: 'Notes', webUrl: '', site: { id: 'nb-site', name: 'Papers' } }],
      sections: { nb: [{ id: 's', name: 'Meetings', group: '' }] },
      pages: { s: ids.map((id) => ({ id, title: 'Alpha', created: MADE, lastModified: MADE, webUrl: '' })) },
    }),
  });
  const cardsOf = (...ids: ReadonlyArray<string>): Turn['readers'] => {
    const card = {
      bucketId: 'b1',
      orderHint: '1',
      percentComplete: 0,
      priority: 5,
      start: '',
      due: '',
      completed: '',
      created: MADE,
      assigneeIds: [],
      labels: [],
      createdBy: '',
      etag: 'e1',
    };
    return {
      plan: createPlanReaderFake({
        plans: [{ id: 'p1', title: 'Move', groupId: 'g1' }],
        buckets: { p1: [{ id: 'b1', name: 'To do', orderHint: '1' }] },
        tasks: { p1: ids.map((id) => ({ ...card, id, title: 'Alpha' })) },
        details: Object.fromEntries(ids.map((id) => [id, { description: '', checklist: [], references: [], etag: 'd1' }])),
      }),
    };
  };

  for (const [source, readersOf] of Object.entries({ notebook: pagesOf, plan: cardsOf }))
    it(
      `has its note in the ${source}`,
      async () => {
        const asked = ASKED[source] ?? {};
        const disk = emptyDisk();
        await runOn(disk, { ...BEFORE, readers: readersOf('a', 'b') }, asked);
        await runOn(disk, { ...BEFORE, readers: readersOf('b') }, asked);
        const kills = await killedAnywhere(disk, { day: '2026-09-11', readers: readersOf('b') }, asked, async (killed, most) => {
          await runOn(killed, { day: '2026-09-12', readers: readersOf('x', 'b') }, asked);
          expect({ most, notes: notesIn(killed).length, ...strayIn(killed), lines: linesOf(killed) }).toEqual({ most, notes: 2, unnamed: [], missing: [], lines: [] });
        });
        expect(kills).toBeGreaterThan(2);
      },
      LONG
    );
});

describe('a chat that is not in the list any more after a run that was killed', () => {
  const chatsOf = (...held: ReadonlyArray<readonly [id: string, topic: string, hour: number]>): Turn['readers'] => ({
    chat: createChatReaderFake({
      chats: held.map(([id, topic, hour]) => ({ id, kind: 'group', topic, members: [], lastMessageAt: `2026-09-09T0${hour}:00:00Z` })),
      messages: Object.fromEntries(
        held.map(([id, , hour]) => [id, [{ id: 'm1', author: 'Jane Doe', sent: '2026-09-08T09:00:00Z', text: `Chat ${id} at ${hour}.`, files: [], pictures: 0, webUrl: '' }]])
      ),
    }),
  });

  it('keeps its note, which that run had moved aside for its new name', async () => {
    const asked = ASKED['chats'] ?? {};
    const first = emptyDisk();
    await runOn(first, { day: '2026-10-10', readers: chatsOf(['i1', 'Delta', 2]) }, asked);
    const next: Turn = { day: '2026-10-10', readers: chatsOf(['i1', 'Beta', 3], ['i2', 'Beta', 4]) };
    const kills = await killedAnywhere(first, next, asked, async (disk, most) => {
      await runOn(disk, { day: '2026-10-10', readers: chatsOf(['i2', 'Beta', 4]) }, asked);
      const texts = notesIn(disk).map((path) => disk.written.get(path) ?? '');
      expect({ most, chats: ['Chat i1', 'Chat i2'].filter((words) => texts.some((text) => text.includes(words))) }).toEqual({ most, chats: ['Chat i1', 'Chat i2'] });
      expect({ most, missing: strayIn(disk).missing }).toEqual({ most, missing: [] });
    });
    expect(kills).toBeGreaterThan(2);
  });
});

describe('a note that comes back from the archive', () => {
  const asked = ASKED['notebook'] ?? {};
  const NOTE = 'kb/OneNote/Notes/Meetings/Kick-off.md';

  // A run that renames the page and is killed right after the old note went to the archive.
  const movedAside = async (): Promise<{ readonly disk: FilesFake; readonly aside: string }> => {
    const first = await firstCopy(asked);
    for (let most = 1; most < 20; most += 1) {
      const disk = withFolders(copyOf(first));
      await runOn(disk, { day: '2026-09-11', end: ' new' }, asked, killedAfter(disk, most).files).catch(() => undefined);
      const [aside] = archivedIn(disk);
      if (aside !== undefined) return { disk, aside };
    }
    throw new Error('never moved');
  };

  it('has the words that somebody wrote into it there, and the next version keeps a copy of them', async () => {
    const { disk, aside } = await movedAside();
    const mine = `${disk.written.get(aside) ?? ''}\nAsk Ben.\n`;
    disk.written.set(aside, mine);

    const { shown } = await runOn(disk, BEFORE, asked);
    expect([disk.written.get(NOTE), disk.written.has(aside)]).toEqual([mine, false]);
    expect(shown).toContain(`Back in place: ${NOTE}.`);

    await runOn(disk, { day: '2026-09-13' }, asked);
    expect(disk.written.get(NOTE)).not.toContain('Ask Ben.');
    expect(archivedIn(disk).map((path) => disk.written.get(path))).toContain(mine);
  });

  it('writes over nothing that stands at its place, and stays in the archive then', async () => {
    const { disk, aside } = await movedAside();
    const old = disk.written.get(aside);
    disk.written.set(NOTE, 'My own page.');

    const { shown } = await runOn(disk, BEFORE, asked);

    expect([disk.written.get(NOTE), disk.written.get(aside)]).toEqual(['My own page.', old]);
    expect(shown).not.toContain('Back in place');
  });
});
