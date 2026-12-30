import { expect, it } from 'bun:test';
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

// More cases of the table in `mail-time-table.test.ts`: the names of the folders, which are read before all else, take most of the time
// of mail. The rule: while mail comes in, the number of waiting conversations goes down as soon as less comes in than one run can read,
// and it never grows only because of how the time is shared.
const STATE = 'kb/Mailbox/.sync-state.json';
const NEWS = 5;
const RUNS_WITH_NEWS = 30;
const QUIET_RUNS = 25;

type Case = { readonly minutes: number; readonly count: number; readonly folder: number; readonly names: number; readonly where: 'any folder' | 'the Inbox and Sent Items' };

const CASES: Case[] = [
  { minutes: 8, count: 40, folder: 20, names: 150, where: 'any folder' },
  { minutes: 29, count: 300, folder: 5, names: 540, where: 'any folder' },
  { minutes: 8, count: 40, folder: 20, names: 150, where: 'the Inbox and Sent Items' },
];

const stateOn = (disk: KeptDisk): MailboxState => {
  const parsed = parseMailboxState(JSON.parse(disk.written.get(STATE) ?? 'null'));
  if (!parsed.ok) throw new Error('the state is not whole');
  return parsed.value;
};

type Held = ReadonlyMap<string, ReadonlyArray<string>>;

// `held` are the mails of each folder. A cursor is the folder and how many of them were read.
const runOnce = async (disk: KeptDisk, held: Held, { minutes, folder: seconds, names }: Case): Promise<MailboxState> => {
  const clock = createRunClock();
  const fake = createMailReaderFake({
    folders: [...held.keys()].map((id) => ({ id, name: `Folder ${id}`, childCount: 0, itemCount: 5 })),
    wellKnown: { inbox: 'f1', sentitems: 'f2' },
  });
  const sync = createSyncMailbox({
    reader: {
      ...fake,
      listFolders: async () => {
        clock.pass(names);
        return fake.listFolders();
      },
      deltaFrom: async (cursor) => {
        const [id = '', seen = ''] = cursor.split(':');
        clock.pass(seconds);
        const mails = held.get(id) ?? [];
        return ok({ messages: mails.slice(Number(seen)).map((mail) => mailOf(mail)), skipped: 0, deltaLink: `${id}:${String(mails.length)}` });
      },
      messageHeaders: async (id) => {
        clock.pass(1);
        return fake.messageHeaders(id);
      },
    },
    files: disk.files,
    renderThread: async ({ root, conversationIds, threadId }) => {
      clock.pass(2);
      const record = { folder: threadId, conversationIds, file: `threads/${threadId}/a.md`, messageIds: [root], lastMessage: '', attachments: [], inlineImages: [] };
      return ok({ kind: 'rendered', thread: { record, linked: {}, attachments: {}, filesSkipped: [], filesFailed: [] } });
    },
    clock,
    logger: createLoggerFake(),
    progress: createProgressFake(),
    kbRoot: 'kb',
    timezone: 'UTC',
  });
  const result = await sync({ maxBytes: 1, dryRun: false, concurrency: 1, time: createRunTime(clock.now, { limitMs: minutes * 60_000 }).of('mailbox') });
  if (!result.ok) throw new Error(result.error.message);
  return stateOn(disk);
};

const folderOf = ({ where, count }: Case, run: number, mail: number): string => `f${String(1 + (where === 'any folder' ? (run * 37 + mail * 11) % count : mail % 2))}`;

it.each(CASES)('$minutes minutes, $count folders, names of $names seconds, new mail in $where: what waits does not grow, and all comes in', async (one) => {
  const ids = Array.from({ length: one.count }, (_, at) => `f${String(at + 1)}`);
  const held = new Map<string, ReadonlyArray<string>>(ids.map((id) => [id, []]));
  const folders = Object.fromEntries(ids.map((id) => [id, { name: `Folder ${id}`, deltaLink: `${id}:0` }]));
  const disk = createKeptDisk({ [STATE]: serializeMailboxState({ ...emptyMailboxState(), folders, lostMailSearched: true }) });
  const waiting: number[] = [];
  let state = stateOn(disk);
  for (let run = 0; run < RUNS_WITH_NEWS + QUIET_RUNS; run += 1) {
    const news = run < RUNS_WITH_NEWS ? Array.from({ length: NEWS }, (_, mail) => mail) : [];
    for (const mail of news) held.set(folderOf(one, run, mail), [...(held.get(folderOf(one, run, mail)) ?? []), `new-${String(run)}-${String(mail)}`]);
    state = await runOnce(disk, held, one);
    waiting.push(Object.keys(state.unresolved ?? {}).length + state.pending.length);
  }

  // A slow folder can bring the mail of some runs at one time. No more than that waits, in the last runs with new mail as in the first.
  expect(Math.max(...waiting)).toBeLessThan(20);
  expect([Object.keys(state.threads).length, waiting.at(-1)]).toStrictEqual([RUNS_WITH_NEWS * NEWS, 0]);
});
