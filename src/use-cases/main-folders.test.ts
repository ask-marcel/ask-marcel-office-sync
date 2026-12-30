import { describe, expect, it } from 'bun:test';
import { emptyMailboxState, parseMailboxState, serializeMailboxState } from '../domain/mail-state.ts';
import type { MailboxState } from '../domain/mail-state.ts';
import { ok } from '../domain/result.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import type { MailReaderSeed } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { createKeptDisk, createRunClock, mailOf } from '../test-helpers/slow-conversation.ts';
import type { KeptDisk } from '../test-helpers/slow-conversation.ts';
import { createRunTime } from './run-time.ts';
import { createSyncMailbox } from './sync-mailbox.ts';

// The small update: mail has 4 minutes, and the folders have 96 seconds of them while something waits, or 192 when nothing does.
const LIMIT = 8 * 60_000;
const STATE = 'kb/Mailbox/.sync-state.json';
const IDS = { inbox: 'in', sentitems: 'sent' };

type World = {
  readonly disk: KeptDisk;
  readonly folders: ReadonlyArray<string>;
  // How many pages a folder still has, one when it is not named. A page takes the seconds of `page`.
  readonly pages?: Readonly<Record<string, number>>;
  readonly page: number;
  readonly wellKnown?: NonNullable<MailReaderSeed['wellKnown']>;
  readonly hasLimit?: boolean;
};

type Ran = { readonly asked: ReadonlyArray<string>; readonly calls: ReadonlyArray<string>; readonly state: MailboxState; readonly failed: ReadonlyArray<string> };

const stateOn = (disk: KeptDisk): MailboxState => {
  const parsed = parseMailboxState(JSON.parse(disk.written.get(STATE) ?? 'null'));
  if (!parsed.ok) throw new Error('the state is not whole');
  return parsed.value;
};

// `news` are the folders that got a new mail since the run before.
const runOnce = async ({ disk, folders, pages = {}, page, wellKnown = IDS, hasLimit = true }: World, news: ReadonlyArray<string> = []): Promise<Ran> => {
  const clock = createRunClock();
  const asked: string[] = [];
  const fake = createMailReaderFake({ folders: folders.map((id) => ({ id, name: `Folder ${id}`, childCount: 0, itemCount: 5 })), wellKnown });
  const sync = createSyncMailbox({
    reader: {
      ...fake,
      // A cursor is the folder and its page, and `end` when all was read.
      deltaFrom: async (cursor) => {
        const [folder = '', at = ''] = cursor.split(':');
        asked.push(cursor);
        clock.pass(page);
        const messages = at !== 'end' || news.includes(folder) ? [mailOf(`${folder}-${at}`)] : [];
        const isLast = at === 'end' || Number(at) >= (pages[folder] ?? 1);
        return ok({ messages, skipped: 0, ...(isLast ? { deltaLink: `${folder}:end` } : { nextLink: `${folder}:${String(Number(at) + 1)}` }) });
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
  const time = hasLimit ? { time: createRunTime(clock.now, { limitMs: LIMIT }).of('mailbox') } : {};
  const result = await sync({ maxBytes: 1, dryRun: false, concurrency: 1, ...time });
  if (!result.ok) throw new Error(result.error.message);
  return { asked, calls: fake.calls, state: stateOn(disk), failed: result.value.notes.failed.map(({ path }) => path) };
};

// Every folder was read before, but for those that begin at a page.
const diskWith = (folders: ReadonlyArray<string>, at: Readonly<Record<string, number>> = {}, more: Partial<MailboxState> = {}): KeptDisk =>
  createKeptDisk({
    [STATE]: serializeMailboxState({
      ...emptyMailboxState(),
      folders: Object.fromEntries(folders.map((id) => [id, { name: `Folder ${id}`, deltaLink: `${id}:${String(at[id] ?? 'end')}` }])),
      lostMailSearched: true,
      ...more,
    }),
  });

const others = (count: number): ReadonlyArray<string> => Array.from({ length: count }, (_, at) => `f${String(at)}`);
const foldersIn = ({ asked }: Ran): ReadonlyArray<string> => asked.map((cursor) => cursor.split(':')[0] ?? '');
const idCalls = ({ calls }: Ran): ReadonlyArray<string> => calls.filter((call) => /:(inbox|sentitems)$/.test(call));

describe('the Inbox and Sent Items in a run with a time limit', () => {
  it('come before all others in each run, also before those that waited, and the others still get further', async () => {
    // 300 slow folders, and the two in the middle and at the end of them.
    const all = [...others(150), 'in', ...others(300).slice(150), 'sent'];
    const world = { disk: diskWith(all), folders: all, page: 2.6 };
    const runs: Ran[] = [];
    for (let run = 0; run < 10; run += 1) runs.push(await runOnce(world, ['in', 'sent']));

    expect(runs.map((ran) => foldersIn(ran).slice(0, 2))).toStrictEqual(runs.map(() => ['in', 'sent']));
    // The new mail of both is written in the first run.
    expect(runs[0]?.state.pending).toStrictEqual([]);
    expect(Object.keys(runs[0]?.state.threads ?? {})).toHaveLength(2);
    // Each run goes on where the one before stopped, and in the end each folder was asked for.
    const [first = [], second = []] = runs.map((ran) => foldersIn(ran).slice(2));
    expect(second[0]).toBe(`f${String(first.length)}`);
    expect(new Set(runs.flatMap(foldersIn)).size).toBe(302);
  });

  it('take only their part of the time when they are very full, and each run gets further in all of them', async () => {
    const all = ['in', 'sent', ...others(12)];
    const world = { disk: diskWith(all, { in: 1, sent: 1 }), folders: all, pages: { in: 40, sent: 40 }, page: 12 };
    const runs: Ran[] = [];
    for (let run = 0; run < 12; run += 1) runs.push(await runOnce(world));
    const count = (ran: Ran | undefined, folder: RegExp): number => ran?.asked.filter((cursor) => folder.test(cursor)).length ?? 0;

    // 192 seconds in all: 48 for each of the two, and the others have the rest.
    expect([count(runs[0], /^in:/), count(runs[0], /^sent:/), count(runs[0], /^f/)]).toStrictEqual([4, 4, 8]);
    expect(runs[0]?.failed).toStrictEqual(['6 folders']);
    expect(
      runs
        .slice(1, 2)
        .flatMap(foldersIn)
        .filter((id) => id.startsWith('f'))
        .slice(0, 4)
    ).toStrictEqual(['f8', 'f9', 'f10', 'f11']);
    // Each page of the two was read one time, and all come to their end.
    const pages = runs.flatMap(({ asked }) => asked).filter((cursor) => /^(in|sent):\d+$/.test(cursor));
    expect(pages).toHaveLength(80);
    expect(new Set(pages).size).toBe(80);
    expect([runs.at(-1)?.state.folders['in']?.deltaLink, runs.at(-1)?.failed]).toStrictEqual(['in:end', []]);
  });

  it('go on with the time that the others leave, and are asked for one time when they are read to their end', async () => {
    const all = ['f0', 'in', 'sent'];
    const world = { disk: diskWith(all, { in: 1 }), folders: all, pages: { in: 40 }, page: 12 };
    const ran = await runOnce(world);

    expect(foldersIn(ran)).toStrictEqual([...Array.from({ length: 4 }, () => 'in'), 'sent', 'f0', ...Array.from({ length: 10 }, () => 'in')]);
    expect([ran.state.folders['in']?.deltaLink, ran.failed]).toStrictEqual(['in:15', ['1 folder']]);
  });

  it('leave one other folder its turn even when they took all the time', async () => {
    const all = ['f0', 'f1', 'in', 'sent'];
    const world = { disk: diskWith(all), folders: all, page: 100 };

    expect(foldersIn(await runOnce(world))).toStrictEqual(['in', 'sent', 'f0']);
    expect(foldersIn(await runOnce(world))).toStrictEqual(['in', 'sent', 'f1']);
  });

  it('are asked for by name one time, and their ids are kept', async () => {
    const all = ['f0', 'in', 'sent'];
    const world = { disk: diskWith(all), folders: all, page: 1 };
    const [first, second] = [await runOnce(world), await runOnce(world)];

    expect(idCalls(first)).toStrictEqual(['wellKnownFolderId:inbox', 'wellKnownFolderId:sentitems']);
    expect([idCalls(second), foldersIn(second)]).toStrictEqual([[], ['in', 'sent', 'f0']]);
    expect(second.state.mainFolders).toStrictEqual({ inbox: 'in', sentItems: 'sent' });
  });
});

describe('the order stays as it was', () => {
  const all = ['f0', 'in', 'sent', 'f1'];

  it.each([
    ['refuses the question', { inbox: { kind: 'transient', message: 'busy' } }, ['wellKnownFolderId:inbox']],
    ['knows no such folder', {}, ['wellKnownFolderId:inbox', 'wellKnownFolderId:sentitems']],
    ['names folders that are not in the list', { inbox: 'other', sentitems: 'another' }, ['wellKnownFolderId:inbox', 'wellKnownFolderId:sentitems']],
  ] as ReadonlyArray<[string, NonNullable<MailReaderSeed['wellKnown']>, ReadonlyArray<string>]>)('when Microsoft %s, and nothing fails', async (_case, wellKnown, calls) => {
    const ran = await runOnce({ disk: diskWith(all), folders: all, page: 1, wellKnown });

    expect([foldersIn(ran), idCalls(ran), ran.failed]).toStrictEqual([all, calls, []]);
  });

  it('when only one of the two is known, that one comes first', async () => {
    const ran = await runOnce({ disk: diskWith(all), folders: all, page: 1, wellKnown: { inbox: 'in' } });

    expect([foldersIn(ran), ran.state.mainFolders]).toStrictEqual([['in', 'f0', 'sent', 'f1'], { inbox: 'in' }]);
  });

  it('in a run with no limit, which does not ask for the two', async () => {
    const ran = await runOnce({ disk: diskWith(all, {}, { mainFolders: { inbox: 'in', sentItems: 'sent' } }), folders: all, page: 1, hasLimit: false });

    expect([foldersIn(ran), idCalls(ran)]).toStrictEqual([all, []]);
  });
});
