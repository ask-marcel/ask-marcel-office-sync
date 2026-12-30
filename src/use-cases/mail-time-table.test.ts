import { describe, expect, it } from 'bun:test';
import { compareText } from '../domain/utilities/compare-text.ts';
import type { MailMessage } from '../domain/mail-message.ts';
import { emptyMailboxState, parseMailboxState, serializeMailboxState } from '../domain/mail-state.ts';
import type { MailboxState } from '../domain/mail-state.ts';
import { ok } from '../domain/result.ts';
import { threadIdOf } from '../domain/thread-id.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { conversationOf, createKeptDisk, createRunClock, mailOf, slowly } from '../test-helpers/slow-conversation.ts';
import type { KeptDisk } from '../test-helpers/slow-conversation.ts';
import { createConvertAttachment } from './convert-attachment.ts';
import { createConvertFile } from './convert-file.ts';
import { createRenderThread } from './render-thread.ts';
import { createRunTime } from './run-time.ts';
import { createSyncMailbox } from './sync-mailbox.ts';

// How the time of mail is shared, as one table: each way in which the folders, a large conversation and the queue can take it, in a
// full and in a small update. In every one new mail is written, all comes to an end, and nothing is lost or read again and again.

const MINUTE = 60_000;
const STATE = 'kb/Mailbox/.sync-state.json';
const BIG = conversationOf(275);
const BIG_THREAD = threadIdOf('big-000');
const OLD = Array.from({ length: 40 }, (_, at) => mailOf(`old-${String(at)}`));
const RUNS_WITH_NEWS = 5;

type Case = { readonly folders: 'slow' | 'fast'; readonly large: 'slow' | 'fast'; readonly queue: 'full' | 'empty'; readonly minutes: 29 | 8 };

const CASES: Case[] = [29, 8].flatMap((minutes) =>
  (['fast', 'slow'] as const).flatMap((folders) =>
    (['fast', 'slow'] as const).flatMap((large) => (['empty', 'full'] as const).map((queue) => ({ folders, large, queue, minutes: minutes as Case['minutes'] })))
  )
);

// Slow folders take 13 minutes in all, which is more than mail has in a small update. Every folder has a cursor.
const FOLDERS = { fast: { count: 3, seconds: 1 }, slow: { count: 300, seconds: 2.6 } } as const;
// A slow conversation takes 18 minutes, which is more than one conversation gets in any run.
const LARGE_MAIL = { fast: 0.05, slow: 4 } as const;

const idOf = (at: number): string => `f${String(at)}`;

const stateBefore = ({ folders, queue }: Case): MailboxState => {
  const queued = queue === 'full' ? ['big-000', ...OLD.map(({ id }) => id)] : [];
  const conversation = (id: string): string => (id === 'big-000' ? 'conv-big' : `conv-${id}`);
  return {
    ...emptyMailboxState(),
    folders: Object.fromEntries(Array.from({ length: FOLDERS[folders].count }, (_, at) => [idOf(at), { name: `Folder ${String(at)}`, deltaLink: `${idOf(at)}:0` }])),
    conversations: Object.fromEntries(queued.map((id) => [conversation(id), { threadId: threadIdOf(id), root: id }])),
    pending: queued.map(threadIdOf),
    lostMailSearched: true,
  };
};

type Ran = { readonly minutes: number; readonly bodies: ReadonlyArray<string>; readonly state: MailboxState; readonly written: number; readonly isComplete: boolean };

// The last folder gets the news, so the run comes to it at the end. With an empty queue, the large conversation is news too.
const runOnce = async (disk: KeptDisk, { folders, large, minutes }: Case, held: ReadonlyArray<MailMessage>): Promise<Ran> => {
  const { count, seconds } = FOLDERS[folders];
  const clock = createRunClock();
  const conversations = Map.groupBy([...OLD, ...BIG, ...held.filter(({ id }) => !id.startsWith('big'))], ({ conversationId }) => conversationId);
  const fake = createMailReaderFake({
    folders: Array.from({ length: count }, (_, at) => ({ id: idOf(at), name: `Folder ${String(at)}`, childCount: 0, itemCount: 5 })),
    conversations: Object.fromEntries(conversations),
  });
  const withFolders = {
    ...fake,
    deltaFrom: async (cursor: string): ReturnType<typeof fake.deltaFrom> => {
      clock.pass(seconds);
      const [folder = '', seen = ''] = cursor.split(':');
      const messages = folder === idOf(count - 1) ? held.slice(Number(seen)) : [];
      return ok({ messages, skipped: 0, deltaLink: `${folder}:${String(Number(seen) + messages.length)}` });
    },
  };
  const reader = slowly(withFolders, clock, (id) => (id.startsWith('big') ? LARGE_MAIL[large] : 1));
  const [logger, progress, drive, { files }] = [createLoggerFake(), createProgressFake(), createDriveReaderFake({}), disk];
  const renderThread = createRenderThread({
    ...{ progress, reader, drive, files, logger, clock, forget: disk.remove },
    sourceName: 'Mailbox',
    mailboxRoot: 'kb/Mailbox',
    timezone: 'UTC',
    convertAttachment: createConvertAttachment({ reader, files, logger, unpackArchive: drive.localArchive, convertLocal: drive.localMarkdown }),
    convertFile: createConvertFile({ reader: drive, files, clock, logger, progress }),
  });
  const before = parseMailboxState(JSON.parse(disk.written.get(STATE) ?? 'null'));
  const sync = createSyncMailbox({ reader, files, renderThread, clock, logger, progress, kbRoot: 'kb', timezone: 'UTC', forget: disk.remove });
  const time = createRunTime(clock.now, { limitMs: minutes * MINUTE }).of('mailbox');
  const result = await sync({ maxBytes: 1_000_000, dryRun: false, concurrency: 1, time });
  const after = parseMailboxState(JSON.parse(disk.written.get(STATE) ?? 'null'));
  if (!result.ok || !before.ok || !after.ok) throw new Error('the run did not end well');
  return {
    minutes: clock.now() / MINUTE,
    bodies: fake.calls.filter((call) => call.startsWith('body:')),
    state: after.value,
    written: Object.keys(after.value.threads).length - Object.keys(before.value.threads).length,
    isComplete: result.value.isComplete === true,
  };
};

type Told = { readonly runs: ReadonlyArray<Ran>; readonly held: ReadonlyArray<MailMessage>; readonly disk: KeptDisk };

const newsOf = (run: number): MailMessage => mailOf(`new-${String(run)}`, { received: `2026-12-20T09:00:0${String(run)}Z` });

// A new mail comes before each of the first runs, and then no more. It ends when a run left nothing to do, or after 40.
const untilDone = async (one: Case): Promise<Told> => {
  const disk = createKeptDisk({ [STATE]: serializeMailboxState(stateBefore(one)) });
  const runs: Ran[] = [];
  let held: ReadonlyArray<MailMessage> = one.queue === 'empty' ? BIG : [];
  const isDone = (): boolean => runs.length > RUNS_WITH_NEWS && [...held, ...BIG].every(({ id }) => runs.at(-1)?.state.threads[threadIdOf(id.startsWith('big') ? 'big-000' : id)]);
  while (runs.length < 40 && !isDone()) {
    if (runs.length < RUNS_WITH_NEWS) held = [...held, newsOf(runs.length)];
    runs.push(await runOnce(disk, one, held));
  }
  return { runs, held, disk };
};

describe.each(CASES)('$folders folders, a $large large conversation, $queue queue, $minutes minutes', (one) => {
  it('new mail is written, all comes to an end, and nothing is lost or read twice', async () => {
    const { runs, held, disk } = await untilDone(one);
    const last = runs.at(-1);
    const wanted = [...held.filter(({ id }) => !id.startsWith('big')), ...(one.queue === 'full' ? OLD : [])].map(({ id }) => threadIdOf(id));

    // Mail is stopped from outside after 60 percent of the time: each run ends by itself before that.
    expect(runs.filter(({ minutes }) => minutes >= one.minutes * 0.6)).toStrictEqual([]);
    // No run only lists while something waits.
    expect(runs.filter(({ written, state, bodies }) => written === 0 && bodies.length === 0 && state.pending.length > 0)).toStrictEqual([]);
    // Everything is there, and nothing waits.
    expect(Object.keys(last?.state.threads ?? {}).toSorted(compareText)).toStrictEqual([...wanted, BIG_THREAD].toSorted(compareText));
    expect([last?.state.pending, last?.state.unresolved, last?.state.retry]).toStrictEqual([[], undefined, {}]);
    // Each mail was read one time, in all the runs together.
    const bodies = runs.flatMap((run) => run.bodies);
    expect(bodies).toHaveLength(wanted.length + BIG.length);
    expect(new Set(bodies).size).toBe(bodies.length);
    // A run after that reads nothing.
    expect((await runOnce(disk, one, held)).bodies).toStrictEqual([]);
  });

  it('a new mail waits for no large conversation and no old queue', async () => {
    const { runs } = await untilDone(one);
    const since = (news: number): number => runs.findIndex(({ state }) => state.threads[threadIdOf(`new-${String(news)}`)] !== undefined) - news;
    const waited = Array.from({ length: RUNS_WITH_NEWS }, (_, news) => since(news));

    // With slow folders, it waits until the run comes to its folder.
    const most = one.folders === 'fast' ? 0 : { 29: 3, 8: 9 }[one.minutes];
    expect(waited.filter((count) => count < 0 || count > most)).toStrictEqual([]);
    expect(runs.length).toBeLessThan(30);
  });
});
