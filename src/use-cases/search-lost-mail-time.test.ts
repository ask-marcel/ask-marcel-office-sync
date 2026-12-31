import { describe, expect, it } from 'bun:test';
import type { MailDeltaPage } from '../domain/mail-message.ts';
import { emptyMailboxState, withFolderCursor } from '../domain/mail-state.ts';
import type { MailboxState } from '../domain/mail-state.ts';
import { ok } from '../domain/result.ts';
import type { Result } from '../domain/result.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { message } from '../test-helpers/lost-mail-mailbox.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import type { ProgressFake } from '../test-helpers/progress-fake.ts';
import type { MailReaderError } from './ports/mail-reader.ts';
import { searchLostMail } from './search-lost-mail.ts';
import type { Searched } from './search-lost-mail.ts';

const PAGES: Readonly<Record<string, MailDeltaPage>> = {
  inbox: { messages: [message('m1', { conversationId: 'c1' })], skipped: 0, nextLink: 'inbox-2' },
  'inbox-2': { messages: [message('m2', { conversationId: 'c2' })], skipped: 0 },
};

const OWED: MailboxState = { ...withFolderCursor(emptyMailboxState(), 'inbox', 'Inbox', 'kept'), lostMail: { done: [], at: [], found: [] } };

type Ran = { readonly searched: Searched; readonly asked: ReadonlyArray<string>; readonly progress: ProgressFake };

const search = async (state: MailboxState, isOver?: () => boolean): Promise<Ran> => {
  const asked: string[] = [];
  const progress = createProgressFake();
  const answer = async (name: string): Promise<Result<MailDeltaPage, MailReaderError>> => {
    asked.push(name);
    return ok(PAGES[name] ?? { messages: [], skipped: 0 });
  };
  const reader = { ...createMailReaderFake(), folderDelta: answer, deltaFrom: answer };
  const folders = [{ id: 'inbox', name: 'Inbox', childCount: 0, itemCount: 2 }];
  const done = await searchLostMail({ reader, logger: createLoggerFake(), progress }, { folders, since: undefined, isOver, save: async () => ok(undefined) }, state);
  if (!done.ok) throw new Error('the search failed');
  return { searched: done.value, asked, progress };
};

describe('the search for lost mail whose time is over', () => {
  it('still reads one page in each run, says why it stopped, and goes on from there', async () => {
    const first = await search(OWED, () => true);

    expect(first.asked).toStrictEqual(['inbox']);
    expect(first.searched.state.lostMail).toMatchObject({ done: [], at: [{ id: 'inbox', next: 'inbox-2' }], found: [{ id: 'm1' }] });
    expect(first.searched.refused).toHaveLength(1);
    expect(first.searched.refused[0]?.reason).toContain('its time in this run was over');

    const second = await search(first.searched.state, () => true);

    expect(second.asked).toStrictEqual(['inbox-2']);
    expect([second.searched.state.lostMail, second.searched.state.lostMailSearched, second.searched.refused]).toStrictEqual([undefined, true, []]);
    expect(second.searched.found).toStrictEqual(['c1', 'c2']);
  });

  it.each([
    ['the time is not over', () => false],
    ['it has no limit', undefined],
  ])('reads all its pages when %s', async (_case, isOver) => {
    expect((await search(OWED, isOver)).asked).toStrictEqual(['inbox', 'inbox-2']);
  });
});
