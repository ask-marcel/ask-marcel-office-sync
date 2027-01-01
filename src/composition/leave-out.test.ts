import { describe, expect, it } from 'bun:test';
import type { LeftOutEntry } from '../domain/left-out-mail.ts';
import { serializeLeftOut } from '../domain/left-out-mail.ts';
import { parseLeaveOutWord } from '../domain/leave-out-word.ts';
import { emptyMailboxState, serializeMailboxState, withConversation, withThread } from '../domain/mail-state.ts';
import type { MailboxState, ThreadRecord } from '../domain/mail-state.ts';
import { LEFT_OUT_PREVIEW, messageRecordOf } from '../domain/message-record.ts';
import type { MessageRecord } from '../domain/message-record.ts';
import { ok } from '../domain/result.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake, FilesFakeSeed } from '../test-helpers/files-fake.ts';
import { runLeaveOut } from './leave-out.ts';
import type { LeaveOutWith } from './leave-out.ts';

const LIST = 'kb/.left-out.json';
const STATE = 'kb/Mailbox/.sync-state.json';
const [WIKI_THREAD, TALK, WAITING] = ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc'];

const mail = (id: string, from: string, over: Partial<MessageRecord> = {}): MessageRecord => ({
  ...messageRecordOf(
    { id, conversationId: 'c', subject: 's', received: '2026-12-03T23:30:00Z', hasAttachments: false, from: { name: from, address: from }, to: [], isDeleted: false },
    { folder: 'Inbox', attachments: [], linked: [] }
  ),
  ...over,
});

const threadOf = (subject: string, messages: ReadonlyArray<MessageRecord>): ThreadRecord => ({
  folder: 'f',
  conversationIds: [],
  file: 'threads/f/n.md',
  messageIds: [],
  lastMessage: '',
  attachments: [],
  inlineImages: [],
  subject,
  messages,
});

const toWiki = { to: [{ name: 'Wiki', address: 'WIKI@contoso.com' }] };
const listed = { preview: LEFT_OUT_PREVIEW };
const WIKI_MAILS = [mail('w1', 'Wiki@Contoso.com'), mail('w2', 'wiki@contoso.com', listed), mail('w3', 'wiki@contoso.com', listed)];
const TALK_MAILS = [
  mail('t1', 'jane@contoso.com', { internetMessageId: '<t1@contoso.com>' }),
  mail('t2', 'wiki@contoso.com', listed),
  mail('t3', 'Me@contoso.com', toWiki),
  mail('t4', 'me@contoso.com', { cc: toWiki.to, received: '2026-11-01T09:00:00Z' }),
  mail('t5', 'me@contoso.com', { ...toWiki, draft: true, received: '2026-12-09T09:00:00Z' }),
  mail('t6', 'jane@contoso.com', toWiki),
  mail('t7', 'me@contoso.com', { to: [{ name: 'Jane', address: 'jane@contoso.com' }, ...toWiki.to], received: '2026-11-02T09:00:00Z' }),
  mail('t8', '', { ...toWiki, from: undefined }),
];

const filed: MailboxState = withConversation(
  withThread(
    withThread(
      { ...emptyMailboxState(), ownAddresses: ['ME@contoso.com', 'me.too@contoso.com'], titles: { [WAITING]: 'Long list' } },
      WIKI_THREAD,
      threadOf('Page changed', WIKI_MAILS)
    ),
    TALK,
    threadOf('Weekly "numbers"', TALK_MAILS)
  ),
  'conv-9',
  { threadId: WAITING, root: '<r@contoso.com>' }
);

const held = withConversation(filed, 'conv-8', { threadId: 'ffffffffff', root: '<q@contoso.com>' });

// No other command works on the list: `leave-out-lock.test.ts` has those.
const FREE: Pick<LeaveOutWith, 'hold' | 'wait'> = { hold: async (_command, work) => ok(await work()), wait: async () => undefined };

type Told = { readonly text: string; readonly code: number; readonly files: FilesFake };

const ask = async (
  word: string | undefined,
  { undo = false, list, more = {} }: { undo?: boolean; list?: ReadonlyArray<LeftOutEntry>; more?: FilesFakeSeed } = {}
): Promise<Told> => {
  const files = createFilesFake({ texts: { [STATE]: serializeMailboxState(held), ...(list === undefined ? {} : { [LIST]: serializeLeftOut(list) }) }, ...more });
  const deps = { files, clock: createClockFake('2026-12-31T20:00:00.000Z'), kbRoot: 'kb', timezone: 'Asia/Shanghai', ...FREE };
  const told = await runLeaveOut(deps, { leaveOut: word === undefined ? undefined : parseLeaveOutWord(word), ...(undo ? { undo } : {}) });
  return { ...told, files };
};

const savedIn = ({ files }: Told): unknown => JSON.parse(files.written.get(LIST) ?? '{}').left_out;

const WIKI: LeftOutEntry = { kind: 'sender', address: 'wiki@contoso.com', since: '2026-12-30' };
const TALKED: LeftOutEntry = { kind: 'conversation', threadId: TALK, subject: '', since: '2026-12-31' };

describe('leave-out', () => {
  it('leaves out a sender, says what stays, and that the owner writes to this address', async () => {
    const told = await ask('wiki@contoso.com', { list: [TALKED] });

    expect(told.text).toBe(
      'Left out: mail from wiki@contoso.com. The text of 1 mail is in the copy and stays. New mail of it is listed without its text.\n' +
        'You wrote 3 mails to this address, the last one on 2026-12-04. It can be a person.'
    );
    expect(told.code).toBe(0);
    expect(savedIn(told)).toEqual([expect.objectContaining({ thread_id: TALK }), { kind: 'sender', address: 'wiki@contoso.com', since: '2027-01-01' }]);
  });

  it('takes an address that the copy does not know, and says so', async () => {
    expect((await ask('news@contoso.com')).text).toBe('Left out: mail from news@contoso.com. The copy has no text of it. New mail of it is listed without its text.');
  });

  it('leaves out a conversation by its thread id, by a mail of it, and while it still waits to be written', async () => {
    const byId = await ask(TALK);

    expect(byId.text).toBe(`Left out: the conversation ${TALK} "Weekly "numbers"". The text of 7 mails is in the copy and stays. New mail of it is listed without its text.`);
    expect(savedIn(byId)).toEqual([{ kind: 'conversation', thread_id: TALK, subject: 'Weekly "numbers"', since: '2027-01-01' }]);
    expect(savedIn(await ask('<t1@contoso.com>'))).toEqual(savedIn(byId));
    expect(savedIn(await ask('t2'))).toEqual(savedIn(byId));
    expect(savedIn(await ask(WAITING))).toEqual([expect.objectContaining({ thread_id: WAITING, subject: 'Long list' })]);
  });

  it('says since when something is left out already, and writes nothing', async () => {
    const told = await ask('Wiki@contoso.com', { list: [WIKI] });

    expect(told.text).toStartWith('Left out since 2026-12-30: mail from wiki@contoso.com.');
    expect([told.code, told.files.writeLog.length]).toEqual([0, 0]);
  });

  it('refuses your own address, a conversation that the copy has not, and a folder with no mailbox', async () => {
    for (const [word, more, text] of [
      ['me@contoso.com', {}, 'me@contoso.com is your own address: nothing was changed'],
      ['dddddddddd', {}, 'the copy has no such conversation: give the thread_id of its note, or the id of one of its mails. Nothing was changed'],
      ['<none@contoso.com>', {}, 'the copy has no such conversation: give the thread_id of its note, or the id of one of its mails. Nothing was changed'],
      ['wiki@contoso.com', { texts: {} }, 'there is no mailbox in kb yet: sync it first, or give its folder with --out'],
    ] as const) {
      const told = await ask(word, { more });

      expect([told.text, told.code, told.files.writeLog.length]).toEqual([text, 2, 0]);
    }
  });

  it('a conversation with no subject is kept with none, and the one mail to a person is counted as one', async () => {
    const told = await ask('ffffffffff');

    expect(told.text).toStartWith('Left out: the conversation ffffffffff "(no subject)".');
    expect(savedIn(told)).toEqual([expect.objectContaining({ subject: '' })]);
    expect((await ask('jane@contoso.com')).text).toEndWith('\nYou wrote 1 mail to this address, the last one on 2026-11-02. It can be a person.');
    expect((await ask(TALK)).text).not.toContain('You wrote');
  });

  it('with nothing after it shows the list, with what is listed without text', async () => {
    expect((await ask(undefined)).text).toBe('Nothing is left out.');
    expect((await ask(undefined, { list: [WIKI, TALKED, { ...TALKED, threadId: 'eeeeeeeeee', subject: 'Old' }] })).text).toBe(
      [
        'mail from wiki@contoso.com, since 2026-12-30: 3 mails without text',
        `the conversation ${TALK} "(no subject)", since 2026-12-31: 1 mail without text`,
        'the conversation eeeeeeeeee "Old", since 2026-12-31: 0 mails without text',
      ].join('\n')
    );
  });
});

describe('leave-out --undo', () => {
  it('takes out the one entry, and counts the texts that the next updates get', async () => {
    const all = await ask('wiki@contoso.com', { undo: true, list: [WIKI] });
    const both = await ask('wiki@contoso.com', { undo: true, list: [WIKI, TALKED] });

    expect(all.text).toBe('No longer left out: mail from wiki@contoso.com. New mail of it gets its text again. The next updates also get the text of 3 mails.');
    expect([all.code, savedIn(all)]).toEqual([0, []]);
    expect(both.text).toEndWith('get the text of 2 mails.');
    expect(savedIn(both)).toEqual([expect.objectContaining({ thread_id: TALK })]);
  });

  it('finds a conversation by its id, also when the copy has it no more, and by one of its mails', async () => {
    const gone: LeftOutEntry = { ...TALKED, threadId: 'eeeeeeeeee', subject: 'Old' };

    expect((await ask('eeeeeeeeee', { undo: true, list: [WIKI, gone], more: {} })).text).toBe(
      'No longer left out: the conversation eeeeeeeeee "Old". New mail of it gets its text again.'
    );
    expect(savedIn(await ask('t1', { undo: true, list: [gone, TALKED] }))).toEqual([expect.objectContaining({ thread_id: 'eeeeeeeeee' })]);
  });

  it('changes nothing when that is not left out', async () => {
    for (const word of ['jane@contoso.com', WIKI_THREAD, 'zz']) {
      const told = await ask(word, { undo: true, list: [WIKI, TALKED] });

      expect([told.text, told.code, told.files.writeLog.length]).toEqual(['That is not left out, so nothing was changed.', 0, 0]);
    }
  });

  it('works in a folder whose mailbox is gone', async () => {
    const texts = { [LIST]: serializeLeftOut([WIKI]) };

    expect((await ask('wiki@contoso.com', { undo: true, more: { texts } })).text).toBe('No longer left out: mail from wiki@contoso.com. New mail of it gets its text again.');
  });
});

describe('a file that the disk refuses', () => {
  it('stops the command, and a damaged list is not written over', async () => {
    const damaged = await ask('wiki@contoso.com', { more: { texts: { [LIST]: '{' } } });

    expect([damaged.code, damaged.files.written.get(LIST)]).toEqual([1, '{']);
    expect(damaged.text).toContain('cannot be used (it is no list)');
  });

  it('stops it when the record of the mailbox is damaged, since nobody knows then what the copy has', async () => {
    const told = await ask('wiki@contoso.com', { more: { texts: { [STATE]: '[]' } } });

    expect(told.text).toBe(`${STATE} is damaged (state is not a mailbox). Nothing was changed. Run ask-marcel-office-sync update first, then try again.`);
    expect([told.code, told.files.writeLog.length]).toEqual([1, 0]);
  });

  it('stops it when the list does not write, and when the record of the mailbox does not read', async () => {
    for (const undo of [false, true]) {
      const told = await ask('wiki@contoso.com', {
        undo,
        more: { texts: { [STATE]: serializeMailboxState(held), [LIST]: serializeLeftOut(undo ? [WIKI] : []) }, failWritesMatching: LIST },
      });

      expect([told.text, told.code]).toEqual([`${LIST} will not write: cannot write ${LIST}`, 1]);
    }
    const files = createFilesFake();
    const readText: FilesFake['readText'] = async (path) => (path === STATE ? { ok: false, error: { kind: 'read-failed', path, message: 'busy' } } : files.readText(path));
    const told = await runLeaveOut({ files: { ...files, readText }, clock: createClockFake(), kbRoot: 'kb', timezone: 'UTC', ...FREE }, {});

    expect(told).toMatchObject({ code: 1, text: expect.stringContaining('cannot be read (busy)') });
  });
});
