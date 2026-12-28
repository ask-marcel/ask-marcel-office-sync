import { describe, expect, it } from 'bun:test';
import type { ChannelPost } from '../domain/channel-post.ts';
import { err, ok } from '../domain/result.ts';
import { createCalendarReaderFake } from '../test-helpers/calendar-reader-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { killedAfter } from '../test-helpers/killed-files.ts';
import { ASKED, emptyDisk, runOn } from '../test-helpers/left-notes-world.ts';
import type { Turn } from '../test-helpers/left-notes-world.ts';
import { createListReaderFake } from '../test-helpers/list-reader-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import { createNotebookReaderFake } from '../test-helpers/notebook-reader-fake.ts';
import { createPeopleReaderFake } from '../test-helpers/people-reader-fake.ts';
import { createPlanReaderFake } from '../test-helpers/plan-reader-fake.ts';
import { createTeamReaderFake } from '../test-helpers/team-reader-fake.ts';

const DAY: Turn = { day: '2026-09-10' };
const NEXT: Turn = { day: '2026-09-11' };

const saidBy = async (source: string, turn: Turn, disk: FilesFake = emptyDisk()): Promise<boolean> => {
  const { outcome } = await runOn(disk, turn, ASKED[source]);
  return outcome.ok && outcome.value.some(({ kind, isComplete }) => kind === source && isComplete === true);
};

const POST: ChannelPost = { id: 'a', subject: 'Launch', author: 'Jane Doe', created: DAY.day, lastModified: DAY.day, deleted: false, webUrl: '', preview: '' };
const TEAM = { teams: [{ id: 'team', name: 'Leads' }], channels: { team: [{ id: 'General', name: 'General' }] }, posts: { General: [POST] }, markdown: { a: 'We launch.' } };
const NOTEBOOK = { notebooks: [{ id: 'nb', name: 'Notes', webUrl: '', site: { id: 'nb-site', name: 'Papers' } }], sections: { nb: [{ id: 's', name: 'Meetings', group: '' }] } };
const ISSUES = { id: 'l1', name: 'Issues', description: '', webUrl: '', template: 'genericList', hidden: false };
const CARD = {
  ...{ id: 't1', title: 'Book', bucketId: 'b1', orderHint: '1', percentComplete: 0, priority: 5, start: '', due: '', completed: '', created: DAY.day },
  ...{ assigneeIds: [], labels: [], createdBy: '', etag: 'e1' },
};
const busy = { kind: 'permanent' as const, message: 'no answer' };

describe('a source says that all of it was read', () => {
  for (const source of Object.keys(ASKED)) {
    it(`when it was: ${source}`, async () => {
      expect(await saidBy(source, DAY)).toBe(true);
    });
  }

  const team = createTeamReaderFake(TEAM);
  const notebook = createNotebookReaderFake(NOTEBOOK);
  const people = createPeopleReaderFake({ members: { team: [{ userId: 'ben', name: 'Ben Roe' }] }, profiles: {} });
  const mail = createMailReaderFake({
    folders: ['inbox', 'later'].map((id) => ({ id, name: id, childCount: 0, itemCount: 0 })),
    pages: [{ messages: [], skipped: 0, deltaLink: 'cursor' }],
  });
  const READ = { messages: [], skipped: 0, deltaLink: 'cursor' };
  const AGAIN = { messages: [], skipped: 0, nextLink: 'next' };
  const lists = createListReaderFake({ lists: { 'nb-site': [ISSUES] } });
  const plan = createPlanReaderFake({
    plans: [{ id: 'p1', title: 'Move', groupId: 'g1' }],
    buckets: { p1: [{ id: 'b1', name: 'To do', orderHint: '1' }] },
    tasks: { p1: [CARD] },
  });
  const partly: ReadonlyArray<readonly [string, string, Turn]> = [
    ['mailbox', 'one of its folders is refused', { ...DAY, readers: { mail: { ...mail, folderDelta: async (id) => (id === 'inbox' ? err(busy) : ok(READ)) } } }],
    ['mailbox', 'a folder is cut short', { ...DAY, readers: { mail: { ...mail, folderDelta: async () => ok(AGAIN), deltaFrom: async () => ok(AGAIN) } } }],
    ['mailbox', 'a file of a mail is refused', { ...DAY, isRefused: true }],
    ['calendar', 'its list is cut short', { ...DAY, readers: { calendar: { ...createCalendarReaderFake({}), eventsDelta: async () => ok({ changes: [], cutShort: true }) } } }],
    ['calendar', 'its list ends with no mark of the end', { ...DAY, readers: { calendar: { ...createCalendarReaderFake({}), eventsDelta: async () => ok({ changes: [] }) } } }],
    ['chats', 'the list of chats is cut', { ...DAY, isCut: true }],
    ['group', 'the list of threads names none', { ...DAY, isListEmpty: true }],
    ['team', 'a post is refused', { ...DAY, isRefused: true }],
    ['team', 'a channel gives no access', { ...DAY, readers: { team: { ...team, postsDelta: async () => err({ kind: 'permanent', message: 'no', status: 403 }) } } }],
    ['team', 'a channel is cut short', { ...DAY, readers: { team: { ...team, postsDelta: async () => ok({ posts: [], cutShort: true }) } } }],
    ['notebook', 'a section is refused', { ...DAY, readers: { notebook: { ...notebook, pages: async () => err(busy) } } }],
    ['lists', 'a list is refused', { ...DAY, readers: { list: { ...lists, columns: async () => err(busy) } } }],
    ['people', 'a profile is refused', { ...DAY, readers: { people: { ...people, profile: async () => err(busy) } } }],
    ['people', 'no team names a person', { ...DAY, readers: { people: { ...people, teamMembers: async () => ok([]) } } }],
    ['plan', 'the details of a card are refused', { ...DAY, readers: { plan: { ...plan, details: async () => err(busy) } } }],
  ];
  for (const [source, why, turn] of partly) {
    it(`and not when ${why}: ${source}`, async () => {
      expect(await saidBy(source, turn)).toBe(false);
    });
  }

  it('and not when the mailbox only ends the work of a run before that was stopped', async () => {
    const disk = emptyDisk();
    // Killed with the work of the first folder saved and no mail written.
    const isQueued = (): boolean => /"pending": \[\s*"/.test(disk.written.get('kb/Mailbox/.sync-state.json') ?? '');
    for (let most = 1; most < 20 && !isQueued(); most += 1) await runOn(disk, DAY, ASKED['mailbox'], killedAfter(disk, most).files).catch(() => undefined);
    expect(isQueued()).toBe(true);
    expect(await saidBy('mailbox', NEXT, disk)).toBe(false);
    expect(await saidBy('mailbox', { day: '2026-09-12' }, disk)).toBe(true);
  });
});
