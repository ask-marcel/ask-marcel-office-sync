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

// Runs of 24 minutes, of which mail has 12, on a mailbox whose folders take longer to read than mail has in one: each run must get further.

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
  // How many seconds the names of the folders take, before the first of them is read.
  readonly names?: number;
};

type Ran = { readonly minutes: number; readonly asked: ReadonlyArray<string>; readonly state: MailboxState; readonly failed: ReadonlyArray<string>; readonly isComplete: boolean };

const foldersOf = (pages: World['pages']): ReadonlyArray<MailFolder> => Object.keys(pages).map((id) => ({ id, name: `Folder ${id}`, childCount: 0, itemCount: 5 }));

const stateOn = (disk: KeptDisk): MailboxState => {
  const parsed = parseMailboxState(JSON.parse(disk.written.get(STATE) ?? 'null'));
  if (!parsed.ok) throw new Error('the state is not whole');
  return parsed.value;
};

const runOnce = async ({ disk, pages, page: seconds, headers = 0, mails = 1, names = 0 }: World): Promise<Ran> => {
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
      listFolders: async () => {
        clock.pass(names);
        return fake.listFolders();
      },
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
  expect([first.minutes, cursorsOf(first), first.failed, first.isComplete]).toStrictEqual([10, 5, ['5 folders'], false]);
  expect(Object.keys(first.state.threads)).toHaveLength(5);

  const second = await runOnce(world);

  // Those that waited come first.
  expect(second.asked).toStrictEqual(['f5:1', 'f6:1', 'f7:1', 'f8:1', 'f9:1']);
  expect([cursorsOf(second), Object.keys(second.state.threads).length]).toStrictEqual([10, 10]);
});

it('one folder that takes longer than a run goes on at the page where it was', async () => {
  const world = { disk: createKeptDisk(), pages: { inbox: 15 }, page: 120 };
  const runs = [await runOnce(world), await runOnce(world), await runOnce(world)];

  expect(runs.flatMap(({ asked }) => asked)).toStrictEqual(Array.from({ length: 15 }, (_, at) => `inbox:${String(at + 1)}`));
  expect(runs.map(({ minutes }) => minutes)).toStrictEqual([10, 10, 10]);
  expect(runs.map(({ state }) => state.folders['inbox']?.deltaLink)).toStrictEqual(['inbox:6', 'inbox:11', 'inbox:end']);
  expect(runs[0]?.failed).toStrictEqual(['1 folder']);
  // Everything is in at the end, each conversation one time.
  expect(Object.keys(runs[2]?.state.threads ?? {})).toHaveLength(15);
  expect(runs[2]?.state.pending).toStrictEqual([]);
  expect((await runOnce(world)).isComplete).toBe(true);
});

it('new conversations whose headers take longer than a run are all in after some runs, and one line names those that wait', async () => {
  const world = { disk: createKeptDisk(), pages: { inbox: 1 }, page: 1, mails: 100, headers: 15 };
  const first = await runOnce(world);

  expect([first.minutes < 14.4, Object.keys(first.state.unresolved ?? {}).length, first.failed]).toStrictEqual([true, 90, ['90 conversations']]);
  expect(first.isComplete).toBe(false);

  let last = first;
  for (let run = 0; run < 9; run += 1) last = await runOnce(world);

  expect(Object.keys(last.state.threads)).toHaveLength(100);
  expect([last.state.unresolved, last.isComplete]).toStrictEqual([undefined, true]);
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

  // Two pages of the search in its part of the time, then the page with the new mail.
  expect(first.asked).toStrictEqual(['inbox:1', 'inbox:2', 'inbox:9']);
  expect(first.state.lostMail?.at).toStrictEqual([{ id: 'inbox', next: 'inbox:3' }]);
  expect(first.failed).toStrictEqual(['the search for mail that is missing, folder Folder inbox']);

  const second = await runOnce(world);

  expect(second.asked.slice(0, 2)).toStrictEqual(['inbox:3', 'inbox:4']);
});

it('slow folders with new mail in each run leave time for the conversations that wait, so all come in', async () => {
  // 40 folders of 20 seconds each take longer than the folders may in one run, and each has four new conversations. With the names of the
  // folders, they would take all the time of mail.
  const pages = Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`f${String(at)}`, 1]));
  const world = { disk: createKeptDisk(), pages, page: 20, mails: 4, headers: 5, names: 150 };
  let last = await runOnce(world);
  for (let run = 0; run < 11; run += 1) last = await runOnce(world);

  expect([Object.keys(last.state.unresolved ?? {}).length, Object.keys(last.state.threads).length]).toStrictEqual([0, 160]);
});
