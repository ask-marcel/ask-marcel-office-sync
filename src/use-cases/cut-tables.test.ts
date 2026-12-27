import { describe, expect, it } from 'bun:test';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import type { CalendarReaderSeed } from '../test-helpers/calendar-reader-fake.ts';
import { BUSY, FOLDERS, MEETING, copiesOf, message, run } from '../test-helpers/repair-world.ts';
import type { Refused, World } from '../test-helpers/repair-world.ts';
import { changeState } from '../test-helpers/change-state.ts';
import type { RunSyncInput } from './run-sync.ts';

// The note of `Region;Amount` and `North;1,50` up to version 0.4.0, and now.
const CUT = '| Region;Amount |  |\n| --- | --- |\n| North;1 | 50 |';
const RIGHT = '| Region | Amount |\n| --- | --- |\n| North | 1,50 |';
const NAME = 'Seats.csv';
const URL = 'https://contoso.sharepoint.com/sites/papers/Seats.csv';

const item = { id: 'i1', name: NAME, kind: 'file', size: 10, path: NAME, lastModified: message.received, cTag: 'v1', webUrl: URL } as const;
const link = { url: URL, driveId: 'd1', itemId: 'i1', name: NAME };

const worldOf = (text: string, now: string, changes: CalendarReaderSeed['changes'] = []): World => ({
  text,
  now,
  mail: { bodies: { m1: 'See the file' }, attachments: { m1: [{ id: 'a1', name: NAME, kind: 'file', contentType: '', size: 10, isInline: false }] }, links: {} },
  drive: { pages: [{ items: [item], deltaLink: 'c1', skipped: 0 }], items: { i1: item } },
  chat: {
    messages: { ch1: [{ id: 't1', author: 'Jane Doe', sent: message.received, text: 'See the file', files: [{ name: NAME, url: URL }], pictures: 0, webUrl: '' }] },
    links: { [URL]: link },
  },
  calendar: { changes, events: { e1: MEETING }, attachments: { e1: [{ id: 'a1', name: NAME, contentType: '', size: 10 }] }, markdown: { a1: text } },
});

// Nothing is new at the source in the second run.
const later = (world: World): World => ({ ...world, drive: { ...world.drive, pages: [{ items: [], deltaLink: 'c2', skipped: 0 }] } });

type Place = { readonly name: string; readonly ask: Partial<RunSyncInput>; readonly state: string };

const PLACES: ReadonlyArray<Place> = [
  { name: 'a mail', ask: { mailbox: true }, state: 'kb/Mailbox/.sync-state.json' },
  { name: 'a group inbox', ask: { groupId: 'g1' }, state: 'kb/Group inboxes/Leads/.sync-state.json' },
  { name: 'a chat', ask: { chats: true }, state: 'kb/Chats/.sync-state.json' },
  { name: 'a meeting', ask: { calendar: true }, state: 'kb/Calendar/.sync-state.json' },
  { name: 'a library', ask: { siteId: 's1', driveIds: ['d1'] }, state: 'kb/SharePoint sites/Papers/.sync-state.json' },
];

const noteIn = (files: FilesFake): readonly [string, string] => [...files.written].find(([path]) => !path.includes('/_archive/') && path.endsWith(`/${NAME}.md`)) ?? ['', ''];

const rowsIn = (files: FilesFake): string => [...files.written].flatMap(([path, text]) => (path.endsWith('changes.jsonl') ? [text] : [])).join('');

const [FIRST, SECOND, THIRD] = ['2026-09-10T10:00:00Z', '2026-09-11T10:00:00Z', '2026-09-12T10:00:00Z'];

// A copy of 0.4.0 with such a note.
const older = async ({ ask }: Place): Promise<FilesFake> => {
  const files = createFilesFake(FOLDERS);
  await run(files, { ...ask, command: 'sync' }, worldOf(CUT, FIRST, [{ id: 'e1', removed: false }]));
  if (!noteIn(files)[1].includes('North;1')) throw new Error('the copy has no such note');
  return files;
};

const refusedWorld = (now: string, refused: Refused): World => {
  const world = later(worldOf(RIGHT, now));
  return {
    ...world,
    mail: { ...world.mail, failCalls: { attachmentMarkdown: refused, attachmentBytes: refused } },
    drive: { ...world.drive, failItems: { i1: refused } },
    calendar: { ...world.calendar, failListing: ['e1'] },
  };
};

describe('a table that an earlier version cut at the wrong places', () => {
  for (const place of PLACES) {
    it(`is read again one time for ${place.name}, and is no news`, async () => {
      const files = await older(place);
      const rows = rowsIn(files);
      const shown = await run(files, place.ask, later(worldOf(RIGHT, SECOND)));

      expect(noteIn(files)[1]).toContain('| North | 1,50 |');
      expect(shown).toContain('could not be read well. It was read again.');
      expect(shown).not.toContain('somebody');
      expect(shown).not.toContain('can be wrong');
      expect([rowsIn(files), copiesOf(files)]).toEqual([rows, []]);
      const note = noteIn(files);
      const again = await run(files, place.ask, later(worldOf('| other |', THIRD)));
      expect([noteIn(files), again.includes('read again')]).toEqual([note, false]);
    });

    it(`goes to the archive as it is when somebody wrote in the note of ${place.name}`, async () => {
      const files = await older(place);
      const [path, text] = noteIn(files);
      files.written.set(path, `${text}\nAsk Ben\n`);
      const shown = await run(files, place.ask, later(worldOf(RIGHT, SECOND)));

      expect(noteIn(files)[1]).toContain('| North | 1,50 |');
      expect(copiesOf(files)).toEqual([`${text}\nAsk Ben\n`]);
      expect(shown).toContain('somebody may have written');
    });

    it(`goes to the archive too when somebody changed only a sign in the note of ${place.name}`, async () => {
      const files = await older(place);
      const [path, text] = noteIn(files);
      const own = text.replace('North;1 | 50', 'North;1 | 5;0');
      files.written.set(path, own);
      const shown = await run(files, place.ask, later(worldOf(RIGHT, SECOND)));

      expect(noteIn(files)[1]).toContain('| North | 1,50 |');
      expect(copiesOf(files)).toEqual([own]);
      expect(shown).toContain('somebody may have written');
    });

    it(`keeps its note while the file of ${place.name} does not come, says it one time, and is tried again`, async () => {
      const files = await older(place);
      const [, text] = noteIn(files);
      const shown = await run(files, place.ask, refusedWorld(SECOND, BUSY));

      expect(noteIn(files)[1]).toBe(text);
      expect(shown).toMatch(/1 CSV file of .+, copied before, could not be read again\. The columns and the numbers in its note can be wrong: .+Seats\.csv\.md/);
      expect(await run(files, place.ask, refusedWorld(SECOND, BUSY))).not.toContain('can be wrong');
      await run(files, place.ask, later(worldOf(RIGHT, THIRD)));
      expect(noteIn(files)[1]).toContain('| North | 1,50 |');
    });

    it(`is asked for one time when it is right as it is, in ${place.name}`, async () => {
      const files = await older(place);
      const shown = await run(files, place.ask, later(worldOf(CUT, SECOND)));
      const state = files.written.get(place.state);

      expect(state).toContain('"cellsAsked": true');
      expect([shown.includes('can be wrong'), shown.includes('read again')]).toEqual([false, false]);
      await run(files, place.ask, later(worldOf(RIGHT, THIRD)));
      expect(noteIn(files)[1]).toContain('North;1');
    });
  }

  it('leaves the record of a copy without one as it is', async () => {
    for (const place of PLACES) {
      const files = createFilesFake(FOLDERS);
      await run(files, { ...place.ask, command: 'sync' }, worldOf(RIGHT, FIRST, [{ id: 'e1', removed: false }]));
      await run(files, place.ask, later(worldOf(RIGHT, SECOND)));

      expect(files.written.get(place.state)).not.toContain('cellsAsked');
    }
  });

  it('is told one time when its file is gone from the library', async () => {
    const files = await older(PLACES[4] ?? { name: '', ask: {}, state: '' });
    const world = later(worldOf(RIGHT, SECOND));
    const gone = { ...world, drive: { ...world.drive, items: {} } };
    const ask = PLACES[4]?.ask ?? {};

    expect(await run(files, ask, gone)).toContain('can be wrong');
    expect(noteIn(files)[1]).toContain('North;1');
    expect(await run(files, ask, { ...gone, now: THIRD })).not.toContain('can be wrong');
  });

  it('is found in a copy of version 0.3.0 too, with no word of a person who wrote nothing', async () => {
    for (const place of PLACES) {
      const files = await older(place);
      const [path] = noteIn(files);
      for (const one of files.written.keys()) if (one.endsWith('.note-texts.json')) files.written.delete(one);
      await changeState(files, place.state, (state) =>
        JSON.stringify(JSON.parse(state, (key, value: unknown) => (['cutAsked', 'wholeLists', 'carriedMended', 'lacking'].includes(key) ? undefined : value)))
      );
      const shown = await run(files, place.ask, later(worldOf(RIGHT, SECOND)));

      expect(files.written.get(path)).toContain('| North | 1,50 |');
      expect(shown).toContain('It was read again.');
      expect(shown).not.toContain('somebody may have written');
      expect([...files.written.keys()].filter((one) => one.includes('/_archive/') && one.endsWith(`${NAME}.md`))).toHaveLength(1);
      expect(shown).not.toContain('can be wrong');
    }
  });
});
