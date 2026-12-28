import type { DepOverrides } from '../composition/build-deps.ts';
import type { MailMessage } from '../domain/mail-message.ts';
import { createCalendarReaderFake } from './calendar-reader-fake.ts';
import { createChatReaderFake } from './chat-reader-fake.ts';
import { createDriveReaderFake } from './drive-reader-fake.ts';
import { createGroupReaderFake } from './group-reader-fake.ts';
import { createListReaderFake } from './list-reader-fake.ts';
import { createMailReaderFake } from './mail-reader-fake.ts';
import { createNotebookReaderFake } from './notebook-reader-fake.ts';
import { createPeopleReaderFake } from './people-reader-fake.ts';
import { createPlanReaderFake } from './plan-reader-fake.ts';
import { createTeamReaderFake } from './team-reader-fake.ts';
import { createTodoReaderFake } from './todo-reader-fake.ts';

// One item, shown to each kind of source as one of its own: a mail thread, a meeting, a page, a card.
export type Item = { readonly id: string; readonly title: string; readonly version: number; readonly files: 1 | 2 };

const MADE = '2026-09-08T09:00:00Z';
const TITLES = ['Alpha', 'alpha', 'Beta', 'Gamma', 'Delta'];

const at = (version: number): string => new Date(Date.parse('2026-09-09T00:00:00Z') + version * 3_600_000).toISOString().replace('.000Z', 'Z');

// The same numbers for the same seed, so a history that fails can be played again.
const numbers = (seed: number): ((most: number) => number) => {
  let state = seed * 7919;
  return (most) => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return Math.floor((state / 4_294_967_296) * most);
  };
};

// What the sources hold before each run: items come, go, change, lose a file, and get another title, which another item can have or
// have had.
export const historyOf = (seed: number, steps: number): ReadonlyArray<ReadonlyArray<Item>> => {
  const pick = numbers(seed);
  const items = new Map<string, Item>();
  let version = 0;
  const change = (): void => {
    version += 1;
    const old = [...items.values()][pick(items.size)];
    const title = TITLES[pick(TITLES.length)] ?? '';
    const what = pick(5);
    if (old === undefined || (what < 2 && items.size < 6)) items.set(`i${version}`, { id: `i${version}`, title, version, files: 2 });
    else if (what === 2 && items.size > 1) items.delete(old.id);
    else if (what === 3) items.set(old.id, { ...old, version, files: 1 });
    else items.set(old.id, { ...old, version, title });
  };
  return Array.from({ length: steps }, () => {
    for (let changes = 1 + pick(3); changes > 0; changes -= 1) change();
    return [...items.values()];
  });
};

const goneFrom = (items: ReadonlyArray<Item>, before: ReadonlyArray<Item>): ReadonlyArray<string> =>
  before.filter(({ id }) => !items.some((item) => item.id === id)).map(({ id }) => id);

const byId = <T>(items: ReadonlyArray<Item>, of: (item: Item) => T): Record<string, T> => Object.fromEntries(items.map((item) => [item.id, of(item)]));

type File = { readonly id: string; readonly name: string; readonly contentType: string; readonly size: number; readonly isInline: boolean };

const fileOf = (id: string, name: string): File => ({ id: `${name}-${id}`, name: `${name}.csv`, contentType: '', size: 10, isInline: false });

const rows = (items: ReadonlyArray<Item>): Record<string, string> =>
  Object.fromEntries(items.flatMap(({ id }) => ['Seats', 'Plan'].map((name) => [`${name}-${id}`, `${name} ${id}`]).concat([[id, `Linked ${id}`]])));

const messagesOf = ({ id, title, version, files }: Item): ReadonlyArray<MailMessage> =>
  Array.from({ length: files }, (_, place) => ({
    ...{ id: `m${place}-${id}`, conversationId: id, subject: title, received: at(version), hasAttachments: true, isDeleted: false },
    ...{ from: { name: 'Jane Doe', address: 'jane@example.com' }, to: [] },
  }));

const fileOfMessage = (id: string): ReadonlyArray<File> => {
  const [place = '', item = ''] = id.split('-');
  return [fileOf(item, place === 'm0' ? 'Seats' : 'Plan')];
};

const SITE = { id: 'nb-site', name: 'Papers' };

const addressOf = ({ id }: Item): string => `https://contoso.sharepoint.com/sites/papers/${id}/Seats.csv`;

// Each kind of source with these items, and `gone` said as deleted where Microsoft says so.
export const readersOf = (items: ReadonlyArray<Item>, before: ReadonlyArray<Item>): DepOverrides => {
  const gone = goneFrom(items, before);
  const body = ({ id, version }: Item): string => `Text of ${id}, version ${version}.`;
  const messages = items.flatMap(messagesOf);
  // Microsoft names a deleted mail too, one that left a thread that stays.
  const lost = before.flatMap(messagesOf).filter(({ id }) => !messages.some((message) => message.id === id));
  const threads = byId(items, messagesOf);
  const letters = {
    conversations: { ...threads, ...Object.fromEntries(items.map((item) => [`g1|${item.id}`, messagesOf(item)])) },
    bodies: Object.fromEntries(messages.map((message) => [message.id, `Words of ${message.id}.`])),
    attachments: Object.fromEntries(messages.map((message) => [message.id, fileOfMessage(message.id)])),
    attachmentTexts: rows(items),
  };
  const base = (item: Item): { readonly id: string; readonly title: string; readonly created: string } => ({ id: item.id, title: item.title, created: MADE });
  return {
    mail: createMailReaderFake({
      folders: [{ id: 'inbox', name: 'Inbox', childCount: 0, itemCount: 1 }],
      pages: [{ messages: [...messages, ...lost.map((message) => ({ ...message, isDeleted: true }))], skipped: 0, deltaLink: 'cursor' }],
      ...letters,
    }),
    group: createGroupReaderFake({
      groups: [{ id: 'g1', name: 'Finance', mail: 'finance@example.com' }],
      threads: { g1: items.toSorted((a, b) => b.version - a.version).map((item) => ({ id: item.id, topic: item.title, lastDelivered: at(item.version), hasAttachments: true })) },
      ...letters,
    }),
    todo: createTodoReaderFake({
      lists: [{ id: 'l1', name: 'Tasks' }],
      tasks: {
        l1: items.map((item) => ({
          ...{ ...base(item), status: 'notStarted', importance: 'normal', notes: body(item), lastModified: at(item.version), due: '', completed: '' },
          ...{ categories: [], steps: [], links: [] },
        })),
      },
    }),
    team: createTeamReaderFake({
      teams: [{ id: 'team', name: 'Leads' }],
      channels: { team: [{ id: 'General', name: 'General' }] },
      posts: {
        General: [
          ...items.map((item) => ({
            id: item.id,
            subject: item.title,
            author: 'Jane Doe',
            created: MADE,
            lastModified: at(item.version),
            deleted: false,
            webUrl: '',
            preview: '',
          })),
          ...gone.map((id) => ({ id, subject: '', author: '', created: MADE, lastModified: at(500), deleted: true, webUrl: '', preview: '' })),
        ],
      },
      deltaLinks: { General: 'cursor' },
      markdown: byId(items, body),
    }),
    people: createPeopleReaderFake({
      members: { team: items.map(({ id, title }) => ({ userId: id, name: title })) },
      profiles: byId(items, ({ id, title }) => ({
        id,
        name: title,
        title: '',
        department: '',
        email: '',
        phones: [],
        office: '',
        enabled: true,
        member: true,
        manager: undefined,
      })),
    }),
    calendar: createCalendarReaderFake({
      changes: [...items.map(({ id }) => ({ id, removed: false })), ...gone.map((id) => ({ id, removed: true }))],
      deltaLink: 'cursor',
      events: byId(items, (item) => ({
        ...{ id: item.id, subject: item.title, kind: 'singleInstance', start: MADE, end: MADE, allDay: false, cancelled: false, organizer: undefined, attendees: [] },
        ...{ location: '', joinUrl: '', webLink: '', recurrence: '', response: 'accepted', categories: [], hasAttachments: true, lastModified: at(item.version), body: body(item) },
      })),
      attachments: byId(items, ({ id, files }) => [fileOf(id, 'Seats'), ...(files === 2 ? [fileOf(id, 'Plan')] : [])]),
      markdown: rows(items),
    }),
    notebook: createNotebookReaderFake({
      notebooks: [{ id: 'nb', name: 'Notes', webUrl: '', site: SITE }],
      sections: { nb: [{ id: 's', name: 'Meetings', group: '' }] },
      pages: { s: items.map((item) => ({ ...base(item), lastModified: at(item.version), webUrl: '' })) },
      markdown: byId(items, body),
    }),
    list: createListReaderFake({
      lists: { [SITE.id]: items.map(({ id, title }) => ({ id, name: title, description: '', webUrl: '', template: 'genericList', hidden: false })) },
      columns: byId(items, () => [{ name: 'Title', label: 'Title', hidden: false, readOnly: false }]),
      rows: byId(items, () => []),
    }),
    plan: createPlanReaderFake({
      plans: [{ id: 'p1', title: 'Move', groupId: 'g1' }],
      buckets: { p1: [{ id: 'b1', name: 'To do', orderHint: '1' }] },
      tasks: {
        p1: items.map((item) => ({
          ...{ ...base(item), bucketId: 'b1', orderHint: '1', percentComplete: 0, priority: 5, start: '', due: '', completed: '', assigneeIds: [], labels: [] },
          ...{ createdBy: '', etag: `e${item.version}` },
        })),
      },
      details: byId(items, (item) => ({ description: body(item), checklist: [], references: [], etag: `d${item.version}` })),
    }),
    chat: createChatReaderFake({
      chats: items.map(({ id, title, version }) => ({ id, kind: 'group', topic: title, members: [], lastMessageAt: at(version) })),
      messages: byId(items, (item) => [
        { id: `t-${item.id}`, author: 'Jane Doe', sent: MADE, text: `Hello from ${item.id}.`, files: [{ name: 'Seats.csv', url: addressOf(item) }], pictures: 0, webUrl: '' },
      ]),
      links: Object.fromEntries(items.map((item) => [addressOf(item), { url: addressOf(item), driveId: 'd1', itemId: item.id, name: 'Seats.csv' }])),
    }),
    // The file that each chat links to.
    reader: createDriveReaderFake({
      sites: [{ ...SITE, webUrl: 'https://contoso.sharepoint.com/sites/papers' }],
      drives: [{ id: 'd1', name: 'Docs' }],
      items: byId(items, (item) => ({
        ...{ id: item.id, name: 'Seats.csv', kind: 'file', size: 10, path: 'Seats.csv', lastModified: at(item.version) },
        ...{ cTag: `v${item.version}`, webUrl: addressOf(item) },
      })),
      markdown: rows(items),
    }),
  };
};
