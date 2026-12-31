import { describe, expect, it } from 'bun:test';
import type { MailFolder } from '../domain/mail-folder.ts';
import { emptyMailboxState, parseMailboxState, serializeMailboxState } from '../domain/mail-state.ts';
import type { MailboxState, ThreadRecord } from '../domain/mail-state.ts';
import type { Result } from '../domain/result.ts';
import { ok } from '../domain/result.ts';
import { threadIdOf } from '../domain/thread-id.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import type { LoggerFake } from '../test-helpers/logger-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import type { MailReaderSeed } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import type { ProgressFake } from '../test-helpers/progress-fake.ts';
import { createKeptDisk, createRunClock, mailOf } from '../test-helpers/slow-conversation.ts';
import type { StepError } from './ports/step-error.ts';
import type { RenderThreadInput, RenderThreadOutcome } from './render-thread.ts';
import type { SourceTime } from './run-time.ts';
import { createSyncMailbox } from './sync-mailbox.ts';
import type { SourceRun } from './sync-site.ts';

const STATE = 'kb/Mailbox/.sync-state.json';
const INBOX: MailFolder = { id: 'inbox', name: 'Inbox', childCount: 0, itemCount: 5 };

const record = (id: string, over: Partial<ThreadRecord> = {}): ThreadRecord => ({
  folder: `2026-12-18-${id}`,
  conversationIds: [`conv-${id}`],
  file: `threads/2026-12-18-${id}/${id}.md`,
  messageIds: [id],
  lastMessage: '2026-12-18T09:00:00Z',
  attachments: [],
  inlineImages: [],
  ...over,
});

const written = (id: string): RenderThreadOutcome => ({ kind: 'rendered', thread: { record: record(id), linked: {}, attachments: {}, filesSkipped: [], filesFailed: [] } });

// Conversations that the state knows, so no header of theirs is read.
const stateOf = (known: ReadonlyArray<string>, over: Partial<MailboxState> = {}): MailboxState => ({
  ...emptyMailboxState(),
  folders: { inbox: { name: 'Inbox', deltaLink: 'cursor-1' } },
  conversations: Object.fromEntries(known.map((id) => [`conv-${id}`, { threadId: threadIdOf(id), root: id }])),
  titles: Object.fromEntries(known.map((id) => [threadIdOf(id), `Subject ${id}`])),
  ...over,
});

type Ran = {
  readonly result: Result<SourceRun, StepError>;
  readonly state: MailboxState;
  readonly order: ReadonlyArray<string>;
  readonly paths: ReadonlyArray<string>;
  readonly calls: ReadonlyArray<string>;
  readonly logger: LoggerFake;
  readonly progress: ProgressFake;
};

type Given = {
  readonly state: MailboxState;
  readonly news?: ReadonlyArray<string>;
  readonly outcome?: (id: string, input: RenderThreadInput) => RenderThreadOutcome;
  readonly time?: SourceTime;
  readonly reader?: MailReaderSeed;
  readonly texts?: Readonly<Record<string, string>>;
  readonly library?: string;
};

const run = async ({ state, news = [], outcome = written, time, reader: seed, texts = {}, library }: Given): Promise<Ran> => {
  const disk = createKeptDisk({ [STATE]: serializeMailboxState(state), ...texts });
  const reader = createMailReaderFake({ folders: [INBOX], pages: [{ messages: news.map((id) => mailOf(id)), skipped: 0, deltaLink: 'cursor-2' }], ...seed });
  const order: string[] = [];
  const [logger, progress] = [createLoggerFake(), createProgressFake()];
  const sync = createSyncMailbox({
    reader,
    files: disk.files,
    renderThread: async (input) => {
      order.push(input.root);
      return ok(outcome(input.root, input));
    },
    clock: createRunClock(),
    logger,
    progress,
    kbRoot: 'kb',
    timezone: 'Europe/Paris',
    forget: disk.remove,
    library,
  });
  const result = await sync({ maxBytes: 1, dryRun: false, concurrency: 1, time });
  const parsed = parseMailboxState(JSON.parse(disk.written.get(STATE) ?? 'null'));
  if (!parsed.ok) throw new Error('the state is not whole');
  return { result, state: parsed.value, order, paths: [...disk.written.keys()], calls: reader.calls, logger, progress };
};

const failedOf = ({ result }: Ran): ReadonlyArray<{ readonly path: string; readonly reason: string }> => (result.ok ? result.value.notes.failed : []);
const isComplete = ({ result }: Ran): boolean => result.ok && result.value.isComplete === true;
const ids = (...named: ReadonlyArray<string>): ReadonlyArray<string> => named.map(threadIdOf);

describe('a queue that an earlier run left', () => {
  it('comes after the new mail, and one that was slow before comes last', async () => {
    const kept = { [`kb/Mailbox/.unfinished/${threadIdOf('slow')}/a/.text.json`]: '{"text":"a"}' };
    const ran = await run({ state: stateOf(['slow', 'old', 'new'], { pending: ids('slow', 'old') }), news: ['new'], texts: kept });

    expect(ran.order).toStrictEqual(['new', 'old', 'slow']);
    expect(ran.calls).toContain('deltaFrom:cursor-1');
    expect([ran.state.pending, ran.state.folders['inbox']?.deltaLink, isComplete(ran)]).toStrictEqual([[], 'cursor-2', false]);
    // The next run finds no queue, and can say that all was read.
    expect(isComplete(await run({ state: ran.state }))).toBe(true);
  });

  it('does not stand still on the screen for the pages of the folders: the count there is for the queue', async () => {
    const pages = [
      { messages: [mailOf('one')], skipped: 0, nextLink: 'page-2' },
      { messages: [mailOf('two')], skipped: 0, deltaLink: 'cursor-2' },
    ];
    const ran = await run({ state: stateOf(['old', 'one', 'two'], { pending: ids('old') }), reader: { pages } });

    expect(ran.order).toHaveLength(3);
    expect(ran.progress.started).toStrictEqual([{ total: 3, what: 'Mailbox' }]);
    expect([ran.progress.details, ran.progress.dones]).toStrictEqual([[], [null]]);
  });

  it('is written also when the folders are refused, and the run names what it did not read', async () => {
    const busy = { kind: 'throttled', message: 'busy' } as const;
    const state = stateOf(['old'], { pending: ids('old') });
    const unlisted = await run({ state, reader: { folders: [{ ...INBOX, childCount: 1 }], failCalls: { listChildFolders: busy, deltaFrom: busy, folderDelta: busy } } });

    expect(unlisted.order).toStrictEqual(['old']);
    expect(failedOf(unlisted)).toStrictEqual([{ path: 'Mailbox', reason: 'no folder was read, so new mail is missing, and the next run asks again: busy' }]);
    expect(isComplete(unlisted)).toBe(false);
  });

  it('waits when the sign-in ended: every read after it would fail the same way', async () => {
    const ran = await run({ state: stateOf(['old'], { pending: ids('old') }), reader: { failWith: { kind: 'auth', message: 'signed out' } } });

    expect(ran.result.ok).toBe(false);
    expect(ran.order).toHaveLength(0);
    expect(ran.state.pending).toStrictEqual([...ids('old')]);
  });
});

describe('a conversation whose time is over', () => {
  const some: RenderThreadOutcome = { kind: 'unfinished', read: 12, total: 275 };

  it('goes behind the others, is named with how far it came, and leaves the mailbox incomplete', async () => {
    const ran = await run({ state: stateOf(['slow', 'old'], { pending: ids('slow', 'old') }), outcome: (id) => (id === 'slow' ? some : written(id)) });

    expect(ran.state.pending).toStrictEqual([...ids('slow')]);
    expect(failedOf(ran)).toMatchObject([
      {
        path: 'thread Subject slow',
        reason: '12 of 275 messages are read, and its note is not written yet, because its time in this run was over: the next run goes on from there',
      },
    ]);
    expect(ran.state.retry).toStrictEqual({});
    expect(isComplete(ran)).toBe(false);
    expect(ran.logger.calls.filter(({ event }) => event === 'thread.unfinished')).toStrictEqual([{ level: 'warn', event: 'thread.unfinished', meta: { read: 12, total: 275 } }]);
  });

  it('gets its own time from the run', async () => {
    const mine = (): boolean => true;
    let given: RenderThreadInput['isOver'];
    await run({
      state: stateOf(['old'], { pending: ids('old') }),
      time: { isOver: () => false, partOf: () => () => false, ofThread: () => mine },
      outcome: (id, input) => {
        given = input.isOver;
        return written(id);
      },
    });

    expect(given).toBe(mine);
  });
});

describe('the time for mail', () => {
  it('leaves what it did not reach in its place, and says how many in one line', async () => {
    let done = 0;
    const time = { isOver: () => done >= 1, partOf: () => () => false, ofThread: () => () => false };
    const outcome = (id: string): RenderThreadOutcome => {
      done += 1;
      return written(id);
    };
    const three = await run({ state: stateOf(['a', 'b', 'c'], { pending: ids('a', 'b', 'c') }), time, outcome });
    done = 0;
    const two = await run({ state: stateOf(['a', 'b'], { pending: ids('a', 'b') }), time, outcome });

    expect(three.order).toStrictEqual(['a']);
    expect(three.state.pending).toStrictEqual([...ids('b', 'c')]);
    const reason = 'not read yet, because the time of its source in this run was over: the next run goes on';
    expect([failedOf(three), failedOf(two)]).toMatchObject([[{ path: '2 conversations', reason }], [{ path: '1 conversation', reason }]]);
    expect(three.result.ok && three.result.value.summary.failed).toBe(1);
    expect(isComplete(three)).toBe(false);
  });
});

describe('what was kept of a slow conversation', () => {
  it('goes when the mailbox has the conversation no more, and stays for one that is written, queued or tried again', async () => {
    const all = ['filed', 'queued', 'tried', 'gone'];
    const texts = Object.fromEntries(all.map((id) => [`kb/Mailbox/.unfinished/${threadIdOf(id)}/a/.text.json`, '{"text":"a"}']));
    const state = stateOf(all, {
      threads: { [threadIdOf('filed')]: { ...record('filed'), form: 99 } },
      pending: ids('queued'),
      retry: { [threadIdOf('tried')]: { attempts: 3, reason: 'permanent: no' } },
    });
    const ran = await run({ state, texts, outcome: () => ({ kind: 'unfinished', read: 1, total: 2 }) });

    const kept = ran.paths.filter((path) => path.includes('.unfinished')).map((path) => path.split('/')[3] ?? '');
    expect(kept.toSorted((left, right) => left.localeCompare(right))).toStrictEqual([...ids('filed', 'queued', 'tried')].toSorted((left, right) => left.localeCompare(right)));
  });
});

describe('a note with the plain text of a message', () => {
  const simple = { count: 3, day: '2026-12-18', library: '1.0.0' };
  const held = stateOf(['filed'], { threads: { [threadIdOf('filed')]: record('filed', { simple, form: 99 }) } });

  it('is written again with another version of the library or after a week, and is left alone before', async () => {
    const same = await run({ state: held, library: '1.0.0' });
    const other = await run({ state: held, library: '1.1.0' });
    const older = await run({
      state: stateOf(['filed'], { threads: { [threadIdOf('filed')]: record('filed', { simple: { ...simple, day: '2026-12-13' }, form: 99 }) } }),
      library: '1.0.0',
    });

    expect([same.order, other.order, older.order]).toStrictEqual([[], ['filed'], ['filed']]);
    expect(same.state.threads[threadIdOf('filed')]?.simple).toStrictEqual(simple);
  });
});
