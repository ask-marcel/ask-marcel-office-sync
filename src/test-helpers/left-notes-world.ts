import { buildDeps } from '../composition/build-deps.ts';
import type { DepOverrides } from '../composition/build-deps.ts';
import { readConfig } from '../composition/config.ts';
import type { ChannelPost } from '../domain/channel-post.ts';
import type { Person } from '../domain/person.ts';
import { ok } from '../domain/result.ts';
import type { AppendText, Files, RemoveFile } from '../use-cases/ports/files.ts';
import type { RunSync, RunSyncInput } from '../use-cases/run-sync.ts';
import { createCalendarReaderFake } from './calendar-reader-fake.ts';
import { createChatReaderFake } from './chat-reader-fake.ts';
import { createClockFake } from './clock-fake.ts';
import { createDriveReaderFake } from './drive-reader-fake.ts';
import { createFilesFake } from './files-fake.ts';
import type { FilesFake } from './files-fake.ts';
import { createGroupReaderFake } from './group-reader-fake.ts';
import { createListReaderFake } from './list-reader-fake.ts';
import { createLoggerFake } from './logger-fake.ts';
import { createMailReaderFake } from './mail-reader-fake.ts';
import type { MailReaderSeed } from './mail-reader-fake.ts';
import { createNotebookReaderFake } from './notebook-reader-fake.ts';
import { createPeopleReaderFake } from './people-reader-fake.ts';
import { createPlanReaderFake } from './plan-reader-fake.ts';
import { createProgressFake } from './progress-fake.ts';
import { createPromptFake } from './prompt-fake.ts';
import { createPruneDiskFake } from './prune-disk-fake.ts';
import { createTeamReaderFake } from './team-reader-fake.ts';
import { createTodoReaderFake } from './todo-reader-fake.ts';
import { withFolders } from './whole-copy-world.ts';

const MADE = '2026-09-08T09:00:00Z';

// What Microsoft has at the time of a run: the end of each title, the day of the last change, whether the items are gone, and what it
// refuses.
export type Turn = {
  readonly day: string;
  // The day of the run, when it is not the one of the last change.
  readonly now?: string;
  readonly end?: string;
  readonly isGone?: boolean;
  readonly isRefused?: boolean;
  // The list of chats ends before its end, or the one of the threads names nothing.
  readonly isCut?: boolean;
  readonly isListEmpty?: boolean;
  // The names of the list of tasks and of the plan.
  readonly list?: string;
  readonly plan?: string;
  // Another folder for the knowledge base, as a shared one has on a second computer.
  readonly kbRoot?: string;
  // Readers in the place of those that this turn makes.
  readonly readers?: DepOverrides;
  // What the person answers, who then chooses the source from the list.
  readonly answers?: ReadonlyArray<string>;
};

const REFUSED = { kind: 'permanent' as const, message: 'no answer' };
const PAPERS = { id: 'nb-site', name: 'Papers' };

const PLAIN = { end: '', isGone: false, isRefused: false, isCut: false, isListEmpty: false, list: 'Tasks', plan: 'Move' };

const sources = (turn: Turn): DepOverrides => {
  const { day, end, isGone, isRefused, isCut, isListEmpty, list, plan } = { ...PLAIN, ...turn };
  const changed = `${day}T09:00:00Z`;
  const items = <T>(...held: ReadonlyArray<T>): ReadonlyArray<T> => (isGone ? [] : held);
  const mail = {
    ...{ id: `m1${end}`, conversationId: 'c1', subject: `Budget${end}`, received: changed, hasAttachments: true, isDeleted: false },
    ...{ from: { name: 'Jane Doe', address: 'jane@example.com' }, to: [] },
  };
  const file = { id: 'a1', name: 'Seats.csv', contentType: '', size: 10, isInline: false };
  // One thread of the group is always there: a list that names none is taken as a fault.
  const always = { ...mail, id: 'm0', conversationId: 'c0', subject: 'Rooms', received: MADE, hasAttachments: false };
  const letters: MailReaderSeed = {
    conversations: { c1: items(mail), 'g1|c1': items(mail), 'g1|c0': [always] },
    bodies: { [mail.id]: 'The budget is ready.', m0: 'Two rooms are free.' },
    attachments: { [mail.id]: [file] },
    attachmentTexts: { a1: 'Row 1' },
    ...(isRefused ? { failCalls: { attachmentMarkdown: REFUSED, attachmentBytes: REFUSED } } : {}),
  };
  const event = {
    ...{ id: 'e1', subject: `Offsite${end}`, kind: 'singleInstance' as const, start: MADE, end: MADE, allDay: false, cancelled: false, organizer: undefined },
    ...{ attendees: [], location: '', joinUrl: '', webLink: '', recurrence: '', response: 'accepted', categories: [], hasAttachments: true },
    ...{ lastModified: changed, body: 'Bring your plan.' },
  };
  const task = {
    ...{ id: 't1', title: `Call${end}`, status: 'notStarted', importance: 'normal', notes: 'Ask Ben.', created: MADE, lastModified: changed, due: '', completed: '' },
    ...{ categories: [], steps: [], links: [] },
  };
  const card = {
    ...{ id: 't1', title: `Book${end}`, bucketId: 'b1', orderHint: '1', percentComplete: 0, priority: 5, start: '', due: '', completed: '', created: MADE },
    ...{ assigneeIds: [], labels: [], createdBy: '', etag: `e${day}` },
  };
  const post = (id: string): ChannelPost => ({ id, subject: `Launch${end}`, author: 'Jane Doe', created: MADE, lastModified: changed, deleted: isGone, webUrl: '', preview: '' });
  const person = (id: string, name: string): Person => ({
    id,
    name,
    title: '',
    department: '',
    email: '',
    phones: [],
    office: '',
    enabled: true,
    member: true,
    manager: undefined,
  });
  // A chat has its day for a name, so its words are what changes.
  const talk = { id: 'm1', author: 'Jane Doe', sent: MADE, text: `Ready${end}.`, files: [], pictures: 0, webUrl: '' };
  const chat = createChatReaderFake({
    chats: isCut ? [] : [{ id: 'chat', kind: 'group', topic: `Budget${end}`, members: [], lastMessageAt: changed }],
    messages: { chat: items(talk) },
  });
  return {
    mail: createMailReaderFake({
      folders: [{ id: 'inbox', name: 'Inbox', childCount: 0, itemCount: 1 }],
      pages: [{ messages: items(mail), skipped: 0, deltaLink: 'cursor' }],
      ...letters,
    }),
    group: createGroupReaderFake({
      groups: [{ id: 'g1', name: 'Finance', mail: 'finance@example.com' }],
      threads: {
        g1: isListEmpty
          ? []
          : [...items({ id: 'c1', topic: `Budget${end}`, lastDelivered: changed, hasAttachments: true }), { id: 'c0', topic: 'Rooms', lastDelivered: MADE, hasAttachments: false }],
      },
      ...letters,
    }),
    todo: createTodoReaderFake({ lists: [{ id: 'l1', name: list }], tasks: { l1: items(task) } }),
    team: createTeamReaderFake({
      teams: [{ id: 'team', name: 'Leads' }],
      channels: { team: ['General', 'Plans'].map((name) => ({ id: name, name })) },
      posts: { General: [post('a')], Plans: [post('b')] },
      deltaLinks: { General: 'cursor', Plans: 'cursor' },
      markdown: { a: 'We launch.', b: 'We plan.' },
      ...(isRefused ? { failPosts: ['a'] } : {}),
    }),
    people: createPeopleReaderFake({
      members: { team: ['ben', ...items('jane')].map((userId) => ({ userId, name: userId })) },
      profiles: { jane: person('jane', `Jane Doe${end}`), ben: person('ben', 'Ben Roe') },
    }),
    calendar: createCalendarReaderFake({
      changes: [{ id: 'e1', removed: isGone }],
      deltaLink: 'cursor',
      events: isGone ? {} : { e1: event },
      attachments: { e1: [file] },
      markdown: { a1: 'Row 1' },
    }),
    notebook: createNotebookReaderFake({
      notebooks: [{ id: 'nb', name: 'Notes', webUrl: '', site: PAPERS }],
      sections: { nb: [{ id: 's', name: 'Meetings', group: '' }] },
      pages: { s: items({ id: 'a', title: `Kick-off${end}`, created: MADE, lastModified: changed, webUrl: '' }) },
      markdown: { a: 'We start.' },
    }),
    list: createListReaderFake({
      lists: { [PAPERS.id]: items({ id: 'l1', name: `Issues${end}`, description: '', webUrl: '', template: 'genericList', hidden: false }) },
      columns: { l1: [{ name: 'Title', label: 'Title', hidden: false, readOnly: false }] },
      rows: { l1: [] },
    }),
    plan: createPlanReaderFake({
      plans: [{ id: 'p1', title: plan, groupId: 'g1' }],
      buckets: { p1: [{ id: 'b1', name: 'To do', orderHint: '1' }] },
      tasks: { p1: items(card) },
      details: { t1: { description: 'Two rooms.', checklist: [], references: [], etag: 'd1' } },
    }),
    chat: {
      ...chat,
      listChats: async (cutShort, told) => {
        if (isCut) cutShort?.();
        return chat.listChats(cutShort, told);
      },
    },
    reader: createDriveReaderFake({ sites: [{ ...PAPERS, webUrl: 'https://contoso.sharepoint.com/sites/papers' }] }),
  };
};

const RUN: RunSyncInput = { command: 'sync', driveIds: [], maxBytes: 1000, concurrency: 1, dryRun: false };

// Every kind of source that can leave a note behind.
export const ASKED: Readonly<Record<string, Partial<RunSyncInput>>> = {
  ...{ mailbox: { mailbox: true }, calendar: { calendar: true }, people: { people: true, teamId: 'team' }, chats: { chats: true }, group: { groupId: 'g1' } },
  ...{ todo: { todoListId: 'l1' }, team: { teamId: 'team' }, notebook: { notebookId: 'nb' }, lists: { listsSite: PAPERS.id }, plan: { planId: 'p1' } },
};

export const EVERY: Partial<RunSyncInput> = Object.assign({}, ...Object.values(ASKED));

export type Ran = { readonly outcome: Awaited<ReturnType<RunSync>>; readonly shown: string };

type Program = Pick<ReturnType<typeof buildDeps>, 'runSync' | 'runPrune'> & { readonly shown: ReadonlyArray<string> };

const programOn = (disk: FilesFake, turn: Turn, files: Files): Program => {
  const prompt = createPromptFake(turn.answers ?? []);
  // A run that is killed deletes nothing more either: `exists` is what tells it here.
  const remove: RemoveFile = async (path) => {
    await files.exists(path);
    return createPruneDiskFake(disk).remove(path);
  };
  const appendText: AppendText = async (path, text) => {
    const held = await files.readText(path);
    return files.writeText(path, `${held.ok ? held.value : ''}${text}`);
  };
  const env = turn.kbRoot === undefined ? {} : { KB_ROOT: turn.kbRoot };
  const { runSync, runPrune } = buildDeps(readConfig({ env, interactive: false, timezone: 'UTC', machineTimezone: 'UTC' }), {
    ...sources(turn),
    ...turn.readers,
    files,
    pruneDisk: { ...createPruneDiskFake(disk), remove },
    // So that no line of a run goes to the real disk.
    runFolders: { appendText, removeFolder: async () => ok(undefined) },
    prompt,
    logger: createLoggerFake(),
    progress: createProgressFake(),
    clock: createClockFake(`${turn.now ?? turn.day}T10:00:00Z`),
    api: { graph: {}, fs: {}, sleep: async () => undefined, commands: {} },
  });
  return { runSync, runPrune, shown: prompt.shown };
};

// One run at ten of the day of this turn.
export const runOn = async (disk: FilesFake, turn: Turn, input: Partial<RunSyncInput> = EVERY, files: Files = disk): Promise<Ran> => {
  const { runSync, shown } = programOn(disk, turn, files);
  const outcome = await runSync({ ...RUN, ...input });
  return { outcome, shown: shown.join('\n') };
};

// The command `prune` on that day.
export const pruneOn = async (disk: FilesFake, turn: Turn, days: number): Promise<void> => {
  await programOn(disk, turn, disk).runPrune({ days, dryRun: false, skip: [], keepFolders: [], keepList: new Set() });
};

export const emptyDisk = (): FilesFake => withFolders(createFilesFake());

export const LIST = 'kb/.new-notes.jsonl';

// What each sentence on the screen says of a file that was left, or that is back in its place.
export const LEFT_OR_BACK = /no item has any more|its source still has/;

export const linesOf = (disk: FilesFake): ReadonlyArray<string> => (disk.written.get(LIST) ?? '').split('\n').filter((line) => line !== '');

// The files of the items in the copy, with neither the archive nor what the tool keeps for itself.
export const notesIn = (disk: FilesFake): ReadonlyArray<string> =>
  [...disk.written.keys(), ...disk.binary.keys()]
    .filter((path) => path.split('/').length > 2 && !/^kb\/_(?:archive|runs)\//.test(path) && !path.includes('/_meta/') && !/\/[_.][^/]*$/.test(path))
    .toSorted((one, other) => one.localeCompare(other));

export const archivedIn = (disk: FilesFake): ReadonlyArray<string> =>
  [...disk.written.keys(), ...disk.binary.keys()].filter((path) => path.startsWith('kb/_archive/') && !/\/_[^/]*$/.test(path));

// What the records of the copy name and the disk do not have, and the other way round. A record names a file from the folder of the
// knowledge base or from that of its source.
export const strayIn = (disk: FilesFake): { readonly unnamed: ReadonlyArray<string>; readonly missing: ReadonlyArray<string> } => {
  const names = [...disk.written].flatMap(([path, text]) => {
    const folder = path.slice(0, -'.sync-state.json'.length);
    return path.endsWith('/.sync-state.json') ? [...text.matchAll(/"([^"\\]*)"/g)].flatMap(([, name = '']) => [name, `${folder}${name}`]) : [];
  });
  const notes = notesIn(disk);
  return {
    unnamed: notes.filter((path) => !names.includes(path)),
    missing: names.filter((name) => name.startsWith('kb/') && /\.md$/.test(name) && !/\/_[^/]*$/.test(name) && name.split('/kb/').length === 1 && !notes.includes(name)),
  };
};
