import { expect, it } from 'bun:test';
import type { MailFolder } from '../domain/mail-folder.ts';
import type { MailDeltaPage } from '../domain/mail-message.ts';
import { emptyMailboxState, parseMailboxState, serializeMailboxState } from '../domain/mail-state.ts';
import type { MailboxState } from '../domain/mail-state.ts';
import { ok } from '../domain/result.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { createKeptDisk, createRunClock, mailOf } from '../test-helpers/slow-conversation.ts';
import type { KeptDisk } from '../test-helpers/slow-conversation.ts';
import { createRunTime } from './run-time.ts';
import { createSyncMailbox } from './sync-mailbox.ts';

// Runs of 24 minutes on a mailbox whose folders take longer to read than mail has in one: each run must get further.

const MINUTE = 60_000;
const LIMIT = 24 * MINUTE;
const STATE = 'kb/Mailbox/.sync-state.json';

type World = {
  readonly disk: KeptDisk;
  // The pages of each folder, and how many seconds one of them, and the headers of one message, take.
  readonly pages: Readonly<Record<string, number>>;
  readonly page: number;
  readonly headers?: number;
  readonly mails?: number;
};

type Ran = { readonly minutes: number; readonly asked: ReadonlyArray<string>; readonly state: MailboxState; readonly failed: ReadonlyArray<string>; readonly isComplete: boolean };

const foldersOf = (pages: World['pages']): ReadonlyArray<MailFolder> => Object.keys(pages).map((id) => ({ id, name: `Folder ${id}`, childCount: 0, itemCount: 5 }));

const stateOn = (disk: KeptDisk): MailboxState => {
  const parsed = parseMailboxState(JSON.parse(disk.written.get(STATE) ?? 'null'));
  if (!parsed.ok) throw new Error('the state is not whole');
  return parsed.value;
};

const runOnce = async ({ disk, pages, page: seconds, headers = 0, mails = 1 }: World): Promise<Ran> => {
  const clock = createRunClock();
  const asked: string[] = [];
  // A cursor is the folder and the page after it: `a:2` gives page 2 of a, and `a:end` nothing new.
  const pageAt = (folder: string, at: number): MailDeltaPage => {
    const messages = Array.from({ length: mails }, (_, nth) => mailOf(`${folder}-${String(at)}-${String(nth)}`));
    return { messages, skipped: 0, ...(at < (pages[folder] ?? 0) ? { nextLink: `${folder}:${String(at + 1)}` } : { deltaLink: `${folder}:end` }) };
  };
  const answer = (folder: string, at: string): ReturnType<ReturnType<typeof createMailReaderFake>['deltaFrom']> => {
    asked.push(`${folder}:${at}`);
    clock.pass(seconds);
    return Promise.resolve(ok(at === 'end' ? { messages: [], skipped: 0, deltaLink: `${folder}:end` } : pageAt(folder, Number(at))));
  };
  const fake = createMailReaderFake({ folders: foldersOf(pages) });
  const sync = createSyncMailbox({
    reader: {
      ...fake,
      folderDelta: async (folder) => answer(folder, '1'),
      deltaFrom: async (cursor) => {
        const [folder = '', at = ''] = cursor.split(':');
        return answer(folder, at);
      },
      messageHeaders: async (id) => {
        clock.pass(headers);
        return fake.messageHeaders(id);
      },
    },
    files: disk.files,
    renderThread: async ({ root, conversationIds, threadId }) => {
      const record = { folder: threadId, conversationIds, file: `threads/${threadId}/a.md`, messageIds: [root], lastMessage: '', attachments: [], inlineImages: [] };
      return ok({ kind: 'rendered', thread: { record, linked: {}, attachments: {}, filesSkipped: [], filesFailed: [] } });
    },
    clock,
    logger: createLoggerFake(),
    progress: createProgressFake(),
    kbRoot: 'kb',
    timezone: 'UTC',
  });
  const result = await sync({ maxBytes: 1, dryRun: false, concurrency: 1, time: createRunTime(clock.now, { limitMs: LIMIT }).of('mailbox') });
  if (!result.ok) throw new Error(result.error.message);
  const failed = result.value.notes.failed.map(({ path }) => path);
  return { minutes: clock.now() / MINUTE, asked, state: stateOn(disk), failed, isComplete: result.value.isComplete === true };
};

const cursorsOf = ({ state }: Ran): number => Object.values(state.folders).filter(({ deltaLink }) => deltaLink?.endsWith(':end')).length;

it('ten folders of two minutes each are read in two runs, and the mail of the first ones is in after the first', async () => {
  const pages = Object.fromEntries(Array.from({ length: 10 }, (_, at) => [`f${String(at)}`, 1]));
  const world = { disk: createKeptDisk(), pages, page: 120 };
  const first = await runOnce(world);

  // Mail is stopped after 14.4 minutes, so it must end before.
  expect([first.minutes, cursorsOf(first), first.failed, first.isComplete]).toStrictEqual([12, 6, ['4 folders', '6 conversations'], false]);
  // One of them has its headers, and the next run asks for those of the others.
  expect([first.state.pending.length, Object.keys(first.state.unresolved ?? {}).length]).toStrictEqual([1, 5]);

  const second = await runOnce(world);

  // The four that waited come first.
  expect(second.asked.slice(0, 4)).toStrictEqual(['f6:1', 'f7:1', 'f8:1', 'f9:1']);
  expect([second.minutes, cursorsOf(second)]).toStrictEqual([12, 10]);
});

it('one folder that takes longer than a run goes on at the page where it was', async () => {
  const world = { disk: createKeptDisk(), pages: { inbox: 15 }, page: 120 };
  const runs = [await runOnce(world), await runOnce(world), await runOnce(world)];

  expect(runs.flatMap(({ asked }) => asked)).toStrictEqual(Array.from({ length: 15 }, (_, at) => `inbox:${String(at + 1)}`));
  expect(runs.map(({ minutes }) => minutes)).toStrictEqual([12, 12, 6]);
  expect(runs.map(({ state }) => state.folders['inbox']?.deltaLink)).toStrictEqual(['inbox:7', 'inbox:13', 'inbox:end']);
  expect(runs[0]?.failed).toStrictEqual(['1 folder', '6 conversations']);
  // Everything is in at the end, each conversation one time.
  expect(Object.keys(runs[2]?.state.threads ?? {})).toHaveLength(15);
  expect(runs[2]?.state.pending).toStrictEqual([]);
  expect((await runOnce(world)).isComplete).toBe(true);
});

it('new conversations whose headers take longer than a run are all in after some runs, and one line names those that wait', async () => {
  const world = { disk: createKeptDisk(), pages: { inbox: 1 }, page: 1, mails: 100, headers: 15 };
  const first = await runOnce(world);

  expect([first.minutes < 14.4, Object.keys(first.state.unresolved ?? {}).length, first.failed]).toStrictEqual([true, 52, ['100 conversations']]);
  expect(first.isComplete).toBe(false);

  const later = [await runOnce(world), await runOnce(world), await runOnce(world)];

  expect(Object.keys(later[2]?.state.threads ?? {})).toHaveLength(100);
  expect([later[2]?.state.unresolved, later[2]?.isComplete]).toStrictEqual([undefined, true]);
});

it('the search for lost mail leaves time for the new mail, and goes on in the next run', async () => {
  const disk = createKeptDisk({
    [STATE]: serializeMailboxState({
      ...emptyMailboxState(),
      folders: { inbox: { name: 'Inbox', deltaLink: 'inbox:9' } },
      lostMail: { done: [], at: [], found: [] },
    }),
  });
  const world = { disk, pages: { inbox: 9 }, page: 120 };
  const first = await runOnce(world);

  // Four pages of the search in a third of the run, then the page with the new mail.
  expect(first.asked).toStrictEqual(['inbox:1', 'inbox:2', 'inbox:3', 'inbox:4', 'inbox:9']);
  expect(first.state.lostMail?.at).toStrictEqual([{ id: 'inbox', next: 'inbox:5' }]);
  expect(first.failed).toStrictEqual(['the search for mail that is missing, folder Folder inbox']);

  const second = await runOnce(world);

  expect(second.asked.slice(0, 2)).toStrictEqual(['inbox:5', 'inbox:6']);
});
