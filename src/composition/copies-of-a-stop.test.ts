import { describe, expect, it } from 'bun:test';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { FOLDERS, message, pruneAll, run } from '../test-helpers/repair-world.ts';
import type { World } from '../test-helpers/repair-world.ts';
import { createSlowClock } from '../test-helpers/slow-clock.ts';
import type { UpdateInput } from '../use-cases/update-when-stale.ts';

const LIST = 'kb/.unnamed-copies.jsonl';
const STOPPED = 'Not said before: 1 note was not as the last run had recorded it';

// Each day the mail has a new reply, so its note is written again.
const worldOn = (day: string): World => {
  const mail = { ...message, received: `2026-09-${day}T09:00:00Z` };
  const reply = { ...mail, id: `m${day}`, hasAttachments: false };
  return {
    text: 'Yes.',
    now: `2026-09-${day}T10:00:00Z`,
    delivered: mail.received,
    mail: { conversations: { c1: [mail, reply], 'g1|c1': [mail, reply] }, pages: [{ messages: [reply], skipped: 0, deltaLink: `cursor ${day}` }] },
  };
};

const refusing = (files: FilesFake, isRefused: (path: string) => boolean): FilesFake => ({
  ...files,
  writeText: async (path, text) => (isRefused(path) ? { ok: false, error: { kind: 'write-failed', path, message: 'EPERM' } } : files.writeText(path, text)),
});

const copied = (files: FilesFake): ReadonlyArray<string> => [...files.written.keys()].filter((path) => path.startsWith('kb/_archive/') && path.endsWith('.md'));

const changedNotes = (files: FilesFake): unknown => (JSON.parse(files.written.get('kb/.last-update.json') ?? '{}') as Partial<Record<string, unknown>>)['changed_notes'];

const NAMED = { count: 1, folders: ['_archive/2026-09-09'] };

type Asked = { readonly ask: Partial<UpdateInput>; readonly folder: string };
const KINDS: ReadonlyArray<readonly [string, Asked]> = [
  ['the mailbox', { ask: { mailbox: true }, folder: 'kb/Mailbox' }],
  ['a group inbox', { ask: { groupId: 'g1' }, folder: 'kb/Group inboxes/Leads' }],
];

// A first copy on day 08, and then somebody writes into the note of the mail.
const withWords = async ({ ask, folder }: Asked): Promise<{ readonly files: FilesFake; readonly note: string; readonly mine: string }> => {
  const files = createFilesFake(FOLDERS);
  await run(files, { ...ask, command: 'sync' }, worldOn('08'));
  const note = [...files.written.keys()].find((path) => path.startsWith(`${folder}/threads/`) && path.split('/').length === folder.split('/').length + 3) ?? '';
  const mine = `${files.written.get(note) ?? ''}\nAsk Ben\n`;
  files.written.set(note, mine);
  return { files, note, mine };
};

describe.each(KINDS)('the note of %s that the disk takes, and then refuses the record of the source', (_, asked) => {
  it.each([
    ['at once', {}],
    ['at the end of the source', { saveClock: createSlowClock() }],
  ])('is named one time, by the first run that comes to its end: refused %s', async (_when, pace) => {
    const { files, note, mine } = await withWords(asked);
    const isRefused = (path: string): boolean => path === `${asked.folder}/.sync-state.json` && copied(files).length > 0;

    const first = await run(refusing(files, isRefused), asked.ask, { ...worldOn('09'), ...pace });
    expect([changedNotes(files), first.includes(STOPPED), files.written.get(note)?.includes('Ask Ben')]).toEqual([undefined, false, false]);
    expect(copied(files).map((path) => files.written.get(path))).toEqual([mine]);

    // The record of the run is refused, so a program can't read the name: the next run says it.
    const unkept = await run(
      refusing(files, (path) => path === 'kb/.last-update.json'),
      asked.ask,
      worldOn('09')
    );
    expect(unkept).not.toContain(STOPPED);
    const second = await run(files, asked.ask, worldOn('10'));
    expect([changedNotes(files), second.split(STOPPED).length, files.written.has(LIST)]).toEqual([NAMED, 2, false]);

    const third = await run(files, asked.ask, worldOn('11'));
    expect([changedNotes(files), third.includes('somebody'), copied(files).length]).toEqual([undefined, false, 1]);
  });

  it('is named one time when the disk does not let the note go for days, and the record too on the first', async () => {
    const { files, note } = await withWords(asked);
    const isRefused = (path: string): boolean => path === note || (path === `${asked.folder}/.sync-state.json` && copied(files).length > 0);
    await run(refusing(files, isRefused), asked.ask, worldOn('09'));
    const held = refusing(files, (path) => path === note);

    const shown = await run(held, asked.ask, worldOn('10'));
    expect([changedNotes(files), shown.includes(STOPPED), shown.split('somebody may have written in it').length]).toEqual([NAMED, false, 2]);
    await run(held, asked.ask, worldOn('11'));
    expect(changedNotes(files)).toBeUndefined();
  });

  it('is named by the next run when the disk refuses the record of the run', async () => {
    const { files } = await withWords(asked);
    await run(
      refusing(files, (path) => path === 'kb/.last-update.json'),
      asked.ask,
      worldOn('09')
    );
    expect(files.written.has(LIST)).toBe(true);
    await run(files, asked.ask, worldOn('10'));
    expect([changedNotes(files), files.written.has(LIST)]).toEqual([NAMED, false]);
  });
});

describe('a source that had to stop in a run that comes to its end with another one', () => {
  it('has its copy named by the next run, and one time', async () => {
    const [[, asked] = ['', { ask: {}, folder: '' }]] = KINDS;
    const { files } = await withWords(asked);
    const both = { ...asked.ask, calendar: true };
    const world = (day: string): World => ({ ...worldOn(day), calendar: { changes: [], events: {} } });
    const isRefused = (path: string): boolean => path === 'kb/Mailbox/.sync-state.json' && copied(files).length > 0;

    const first = await run(refusing(files, isRefused), both, world('09'));
    expect([changedNotes(files), first.includes('Mailbox: failed'), first.includes(STOPPED), files.written.has(LIST)]).toEqual([undefined, true, false, true]);
    // The mailbox stops again, and the run names what is from the day before.
    const second = await run(refusing(files, isRefused), both, world('10'));
    expect([changedNotes(files), second.split(STOPPED).length, files.written.has(LIST)]).toEqual([NAMED, 2, false]);
    const third = await run(files, both, world('11'));
    expect([changedNotes(files), third.includes(STOPPED)]).toEqual([undefined, false]);
  });
});

describe('a copy that a later run named, of a note that is still as somebody left it', () => {
  it('is not named again when that note is written at last', async () => {
    const [[, asked] = ['', { ask: {}, folder: '' }]] = KINDS;
    const { files, note } = await withWords(asked);
    const both = { ...asked.ask, calendar: true };
    const world = (day: string): World => ({ ...worldOn(day), calendar: { changes: [], events: {} } });
    const refused = (...paths: ReadonlyArray<string>): FilesFake => refusing(files, (path) => paths.includes(path));

    await run(refused(note, 'kb/.last-update.json'), both, world('09'));
    const second = await run(refused('kb/Mailbox/.sync-state.json'), both, world('10'));
    expect([changedNotes(files), second.split(STOPPED).length]).toEqual([NAMED, 2]);
    const third = await run(files, both, world('11'));
    expect([changedNotes(files), third.includes('somebody'), files.written.get(note)?.includes('Ask Ben'), copied(files).length]).toEqual([undefined, false, false, 1]);
  });
});

describe('a prune alone that copies a page in which somebody wrote', () => {
  it('names it on the screen, so the next update does not say that nobody did', async () => {
    const [[, asked] = ['', { ask: {}, folder: '' }]] = KINDS;
    const { files } = await withWords(asked);
    await run(
      refusing(files, (path) => path === 'kb/.last-update.json'),
      asked.ask,
      worldOn('09')
    );
    const index = 'kb/Mailbox/_index.md';
    files.written.set(index, `${files.written.get(index) ?? ''}\nAsk Jane\n`);
    const said = await pruneAll(files, 7, worldOn('25'));
    expect([copied(files).filter((path) => path.endsWith('_index.md')).length, said.split('somebody may have written in it').length]).toEqual([1, 2]);

    const shown = await run(files, asked.ask, worldOn('26'));
    // The copy of the mail, that no run has named, is still said.
    expect([changedNotes(files), shown.split(STOPPED).length]).toEqual([NAMED, 2]);
  });
});

describe('a run that is killed after it wrote over a note', () => {
  it('leaves the name of the copy for the next run', async () => {
    const [[, asked] = ['', { ask: {}, folder: '' }]] = KINDS;
    const { files, note, mine } = await withWords(asked);
    const killed: FilesFake = {
      ...files,
      writeText: async (path, text) => {
        if (files.written.get(note) !== mine) throw new Error('killed');
        return files.writeText(path, text);
      },
    };
    await run(killed, asked.ask, worldOn('09')).catch(() => undefined);
    expect([files.written.get(note)?.includes('Ask Ben'), changedNotes(files)]).toEqual([false, undefined]);

    const shown = await run(files, asked.ask, worldOn('10'));
    // The records of the killed run are not saved, so the next one also copies notes in which nobody wrote.
    expect(changedNotes(files)).toMatchObject({ folders: expect.arrayContaining(['_archive/2026-09-09']) });
    expect([shown.split(STOPPED).length, files.written.has(LIST)]).toEqual([2, false]);
  });
});
