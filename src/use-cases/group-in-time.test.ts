import { expect, it } from 'bun:test';
import { emptyGroupState, parseGroupState, serializeGroupState } from '../domain/group-state.ts';
import type { GroupState } from '../domain/group-state.ts';
import { threadRef } from '../domain/group-thread.ts';
import type { GroupThread } from '../domain/group-thread.ts';
import type { ThreadRecord } from '../domain/mail-state.ts';
import type { Result } from '../domain/result.ts';
import { ok } from '../domain/result.ts';
import { threadIdOf } from '../domain/thread-id.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createGroupReaderFake } from '../test-helpers/group-reader-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { conversationOf, createKeptDisk, createRunClock, slowly, unlessKilled } from '../test-helpers/slow-conversation.ts';
import { createConvertAttachment } from './convert-attachment.ts';
import { createConvertFile } from './convert-file.ts';
import type { StepError } from './ports/step-error.ts';
import { createRenderThread } from './render-thread.ts';
import type { RenderThreadInput, RenderThreadOutcome } from './render-thread.ts';
import type { SourceTime } from './run-time.ts';
import { createSyncGroup } from './sync-group.ts';
import type { SourceRun } from './sync-site.ts';

// The inbox of a group has the same fault as a mailbox, and the same repair.

const GROUP = { id: 'group-1', name: 'Team North', mail: 'north@example.com' };
const ROOT = 'kb/Group inboxes/Team North';
const STATE = `${ROOT}/.sync-state.json`;

const threadAt = (id: string, day: number): GroupThread => ({ id, topic: `Topic ${id}`, lastDelivered: `2026-12-${day}T09:00:00Z`, hasAttachments: false });

const record = (id: string, over: Partial<ThreadRecord> = {}): ThreadRecord => ({
  folder: `2026-12-18-${id}`,
  conversationIds: [threadRef(GROUP.id, id)],
  file: `threads/2026-12-18-${id}/${id}.md`,
  messageIds: [id],
  lastMessage: '2026-12-18T09:00:00Z',
  attachments: [],
  inlineImages: [],
  ...over,
});

const written = (id: string, day = 18): RenderThreadOutcome => ({
  kind: 'rendered',
  thread: { record: record(id, { lastMessage: `2026-12-${day}T09:00:00Z` }), linked: {}, attachments: {}, filesSkipped: [], filesFailed: [] },
});

type Given = {
  readonly state?: GroupState;
  // Newest first, as Microsoft gives them.
  readonly listing: ReadonlyArray<GroupThread>;
  readonly outcome?: (id: string, input: RenderThreadInput) => RenderThreadOutcome;
  readonly time?: SourceTime;
  readonly slow?: ReadonlyArray<string>;
  readonly library?: string;
};

type Ran = { readonly result: Result<SourceRun, StepError>; readonly state: GroupState; readonly order: ReadonlyArray<string>; readonly kept: ReadonlyArray<string> };

const stateIn = (text: string | undefined): GroupState => {
  const parsed = parseGroupState(JSON.parse(text ?? 'null'));
  if (!parsed.ok) throw new Error('the state is not whole');
  return parsed.value;
};

const run = async ({ state = emptyGroupState(GROUP.id, GROUP.name), listing, outcome = (id) => written(id), time, slow = [], library }: Given): Promise<Ran> => {
  const disk = createKeptDisk({ [STATE]: serializeGroupState(state), ...Object.fromEntries(slow.map((id) => [`${ROOT}/.unfinished/${threadIdOf(id)}/a/.text.json`, '{}'])) });
  const order: string[] = [];
  const sync = createSyncGroup({
    reader: createGroupReaderFake({ threads: { [GROUP.id]: listing } }),
    files: disk.files,
    logger: createLoggerFake(),
    progress: createProgressFake(),
    clock: createRunClock(),
    kbRoot: 'kb',
    forget: disk.remove,
    library,
    renderThreadFor: () => async (input) => {
      order.push(input.root);
      return ok(outcome(input.root, input));
    },
  });
  const result = await sync({ group: GROUP, maxBytes: 1, dryRun: false, concurrency: 1, time });
  const kept = [...disk.written.keys()].filter((path) => path.includes('/.unfinished/')).map((path) => path.split('/')[4] ?? '');
  return { result, state: stateIn(disk.written.get(STATE)), order, kept };
};

const failedOf = ({ result }: Ran): SourceRun['notes']['failed'] => (result.ok ? result.value.notes.failed : []);
const isComplete = ({ result }: Ran): boolean => result.ok && result.value.isComplete === true;

it('a thread whose time is over is asked for again although newer ones landed, and then after all the others', async () => {
  const listing = [threadAt('newer', 20), threadAt('slow', 19)];
  const first = await run({ listing, outcome: (id) => (id === 'slow' ? { kind: 'unfinished', read: 12, total: 275 } : written(id, 20)) });

  expect(first.order).toStrictEqual(['slow', 'newer']);
  expect(failedOf(first)).toMatchObject([
    { path: 'thread Topic slow', reason: '12 of 275 messages are read, and its note is not written yet, because its time in this run was over: the next run goes on from there' },
  ]);
  expect(first.state.retry['slow']?.attempts).toBe(0);
  expect(isComplete(first)).toBe(false);

  const second = await run({ state: first.state, listing: [threadAt('new', 21), ...listing], slow: ['slow'], outcome: (id) => written(id, id === 'new' ? 21 : 19) });

  expect(second.order).toStrictEqual(['new', 'slow']);
  expect(second.state.retry).toStrictEqual({});
  expect(isComplete(second)).toBe(true);
});

it('a slow thread with no try owed keeps its turn, since the date alone would have the next run pass it over', async () => {
  const ran = await run({ listing: [threadAt('newer', 20), threadAt('slow', 19)], slow: ['slow'] });

  expect(ran.order).toStrictEqual(['slow', 'newer']);
});

it('the threads after the end of the time wait for the next run, which takes them whatever their dates', async () => {
  let done = 0;
  const listing = [threadAt('c', 20), threadAt('b', 19), threadAt('a', 18)];
  const time = { isOver: () => done >= 1, partOf: () => () => false, ofThread: () => () => false };
  const outcome = (id: string): RenderThreadOutcome => {
    done += 1;
    return written(id, 25);
  };
  const tried = { ...emptyGroupState(GROUP.id, GROUP.name), retry: { b: { attempts: 1, reason: 'transient: x' } } };
  const first = await run({ state: tried, listing, time, outcome });

  expect(first.order).toStrictEqual(['a']);
  expect(failedOf(first)).toMatchObject([{ path: '2 threads', reason: 'not read yet, because the time of its source in this run was over: the next run goes on' }]);
  expect(first.state.retry['b']).toStrictEqual({ attempts: 1, reason: 'transient: x' });
  expect(first.state.retry['c']?.attempts).toBe(0);
  expect(isComplete(first)).toBe(false);

  const second = await run({ state: first.state, listing });
  expect(second.order).toStrictEqual(['b', 'c']);
});

it('a thread gets its own time from the run', async () => {
  const mine = (): boolean => true;
  let given: RenderThreadInput['isOver'];
  await run({
    listing: [threadAt('a', 18)],
    time: { isOver: () => false, partOf: () => () => false, ofThread: () => mine },
    outcome: (id, input) => {
      given = input.isOver;
      return written(id);
    },
  });

  expect(given).toBe(mine);
});

it('a thread whose files had no time goes on with them', async () => {
  const waits = 'Plan.docx: throttled: the time of its conversation in this run was over, and the next run goes on with its files';
  const given: Array<boolean | undefined> = [];
  const state = { ...emptyGroupState(GROUP.id, GROUP.name), retry: { a: { attempts: 0, reason: waits }, b: { attempts: 1, reason: 'transient: x' } } };
  await run({
    state,
    listing: [threadAt('b', 19), threadAt('a', 18)],
    outcome: (id, input) => {
      given.push(input.goesOn);
      return written(id);
    },
  });

  expect(given).toStrictEqual([true, false]);
});

it('what was kept of a thread goes when the group has it no more', async () => {
  const state = { ...emptyGroupState(GROUP.id, GROUP.name), threads: { a: record('a', { form: 99 }) }, retry: { b: { attempts: 3, reason: 'permanent: no' } } };
  const ran = await run({ state, listing: [threadAt('b', 18), threadAt('a', 18)], slow: ['a', 'b', 'gone'], outcome: () => ({ kind: 'unfinished', read: 1, total: 2 }) });

  expect(ran.kept).toStrictEqual([threadIdOf('a'), threadIdOf('b')]);
});

it('a note with the plain text of a post is written again with another version of the library, or after a week', async () => {
  const held = (day: string): GroupState => ({ ...emptyGroupState(GROUP.id, GROUP.name), threads: { a: record('a', { form: 99, simple: { count: 1, day, library: '1.0.0' } }) } });
  const listing = [threadAt('a', 18)];
  const same = await run({ state: held('2026-12-18'), listing, library: '1.0.0' });
  const other = await run({ state: held('2026-12-18'), listing, library: '1.1.0' });
  const older = await run({ state: held('2026-12-13'), listing, library: '1.0.0' });

  expect([same.order, other.order, older.order]).toStrictEqual([[], ['a'], ['a']]);
});

it('a run that is killed in a thread of 275 posts keeps each post that it read, and the next ones go on from there', async () => {
  const disk = createKeptDisk();
  const posts = conversationOf(275);
  const runOnce = async (): Promise<{ readonly isKilled: boolean; readonly read: ReadonlyArray<string> }> => {
    const clock = createRunClock();
    const fake = createGroupReaderFake({ threads: { [GROUP.id]: [threadAt('big', 19)] }, conversations: { [threadRef(GROUP.id, 'big')]: posts } });
    const reader = slowly(
      fake,
      clock,
      () => 15,
      () => clock.now() >= 30 * 60_000
    );
    const [logger, progress, drive, { files }] = [createLoggerFake(), createProgressFake(), createDriveReaderFake({}), disk];
    const base = { progress, reader, drive, files, logger, clock, timezone: 'Europe/Paris' };
    const convertAttachment = createConvertAttachment({ reader, files, logger, unpackArchive: drive.localArchive, convertLocal: drive.localMarkdown });
    const convertFile = createConvertFile({ reader: drive, files, clock, logger, progress });
    const renderThreadFor = (mailboxRoot: string, sourceName: string): ReturnType<typeof createRenderThread> =>
      createRenderThread({ ...base, mailboxRoot, sourceName, convertAttachment, convertFile });
    const ran = await unlessKilled(
      createSyncGroup({ reader, files, logger, progress, clock, kbRoot: 'kb', renderThreadFor })({ group: GROUP, maxBytes: 1, dryRun: false, concurrency: 1 })
    );
    return { isKilled: ran === undefined, read: fake.calls.filter((call) => call.startsWith('body:')) };
  };
  const runs = [await runOnce(), await runOnce(), await runOnce()];

  expect(runs.map(({ isKilled }) => isKilled)).toStrictEqual([true, true, false]);
  expect(new Set(runs.flatMap(({ read }) => read)).size).toBe(275);
  expect(runs.flatMap(({ read }) => read)).toHaveLength(275);
}, 20_000);

it('one thread of a group is written in each run, also when its list took all the time', async () => {
  const time = { isOver: () => true, partOf: () => () => true, ofThread: () => () => false };
  const ran = await run({ listing: [threadAt('a', 18), threadAt('b', 19)], time });

  expect(ran.order).toStrictEqual(['b']);
});
