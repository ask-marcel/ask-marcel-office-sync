import { expect, it } from 'bun:test';
import { emptyMailboxState, parseMailboxState, serializeMailboxState } from '../domain/mail-state.ts';
import type { MailboxState } from '../domain/mail-state.ts';
import { threadIdOf } from '../domain/thread-id.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { conversationOf, createKeptDisk, createRunClock, mailOf, slowly, unlessKilled } from '../test-helpers/slow-conversation.ts';
import type { KeptDisk } from '../test-helpers/slow-conversation.ts';
import { createConvertAttachment } from './convert-attachment.ts';
import { createConvertFile } from './convert-file.ts';
import { createRenderThread } from './render-thread.ts';
import { createSyncMailbox } from './sync-mailbox.ts';

// Nothing here is new in the version that repaired it, so these tests run on the versions that had the fault too: there, each
// run starts the large conversation again and lists no folder.

const STATE = 'kb/Mailbox/.sync-state.json';
const KILLED_AFTER = 30 * 60_000;
const BIG = conversationOf(275);
const BIG_THREAD = threadIdOf('big-000');

// The state as 0.6.0 left it: the conversation is queued, and its folder was read to the last mail of it.
const blocked = (): MailboxState => {
  const empty = emptyMailboxState();
  return {
    ...empty,
    lastRun: '2026-12-13T08:00:00Z',
    folders: { inbox: { name: 'Inbox', deltaLink: 'cursor-1' } },
    conversations: { 'conv-big': { threadId: BIG_THREAD, root: 'big-000' } },
    pending: [BIG_THREAD],
  };
};

type Ran = { readonly calls: ReadonlyArray<string>; readonly isKilled: boolean; readonly state: MailboxState };

// One run: `seconds` for each mail of the large conversation, and killed after half an hour as the caller does it.
const runOnce = async (disk: KeptDisk, seconds: number): Promise<Ran> => {
  const clock = createRunClock();
  const news = [mailOf('small-1'), mailOf('small-2')];
  const fake = createMailReaderFake({
    folders: [{ id: 'inbox', name: 'Inbox', childCount: 0, itemCount: 300 }],
    pages: [{ messages: news, skipped: 0, deltaLink: 'cursor-2' }],
    conversations: { 'conv-big': BIG, ...Object.fromEntries(news.map((mail) => [mail.conversationId, [mail]])) },
  });
  const reader = slowly(
    fake,
    clock,
    (id) => (id.startsWith('big') ? seconds : 1),
    () => clock.now() >= KILLED_AFTER
  );
  const [logger, progress, drive, { files }] = [createLoggerFake(), createProgressFake(), createDriveReaderFake({}), disk];
  const renderThread = createRenderThread({
    ...{ progress, reader, drive, files, logger, clock },
    sourceName: 'Mailbox',
    mailboxRoot: 'kb/Mailbox',
    timezone: 'Europe/Paris',
    convertAttachment: createConvertAttachment({ reader, files, logger, unpackArchive: drive.localArchive, convertLocal: drive.localMarkdown }),
    convertFile: createConvertFile({ reader: drive, files, clock, logger, progress }),
  });
  const sync = createSyncMailbox({ reader, files, renderThread, clock, logger, progress, kbRoot: 'kb', timezone: 'Europe/Paris' });
  const ran = await unlessKilled(sync({ maxBytes: 1_000_000, dryRun: false, concurrency: 1 }));
  const state = parseMailboxState(JSON.parse(disk.written.get(STATE) ?? 'null'));
  if (!state.ok) throw new Error('the state is not whole');
  return { calls: fake.calls, isKilled: ran === undefined, state: state.value };
};

const notes = ({ written }: KeptDisk): ReadonlyArray<string> =>
  [...written.keys()].filter((path) => path.startsWith('kb/Mailbox/threads/') && path.endsWith('.md')).map((path) => path.split('/').at(-1) ?? '');

it('new mail comes in while a conversation of 275 mails, too slow for one run, still waits', async () => {
  const disk = createKeptDisk({ [STATE]: serializeMailboxState(blocked()) });

  const { calls, isKilled, state } = await runOnce(disk, 120);

  expect(isKilled).toBe(true);
  expect(calls).toContain('deltaFrom:cursor-1');
  expect(notes(disk).toSorted((left, right) => left.localeCompare(right))).toStrictEqual(['subject-small-1.md', 'subject-small-2.md']);
  expect(state.pending).toStrictEqual([BIG_THREAD]);
});

it('a run that is killed in it keeps each mail that it read, and the next ones go on from there until its note is there', async () => {
  const disk = createKeptDisk({ [STATE]: serializeMailboxState(blocked()) });
  const read: string[] = [];
  let runs = 0;
  let ran = await runOnce(disk, 15);
  while (ran.isKilled && runs < 5) {
    read.push(...ran.calls.filter((call) => call.startsWith('body:big')));
    runs += 1;
    ran = await runOnce(disk, 15);
  }
  read.push(...ran.calls.filter((call) => call.startsWith('body:big')));

  expect(runs).toBe(2);
  expect(read).toHaveLength(275);
  expect(new Set(read).size).toBe(275);
  expect(notes(disk)).toContain('page-changed.md');
  expect(ran.state.pending).toHaveLength(0);
}, 20_000);
