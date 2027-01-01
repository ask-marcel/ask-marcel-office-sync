import { expect, it } from 'bun:test';
import { changeLine } from './change-row.ts';
import { MAILBOX_SOURCE, threadChanges } from './mail-changes.ts';
import type { MailMessage } from './mail-message.ts';
import { messageRows } from './mail-meta.ts';
import { emptyMailboxState, withThread } from './mail-state.ts';
import type { ThreadRecord } from './mail-state.ts';
import { LEFT_OUT_PREVIEW, asCopied, isLeftOut, messageRecordOf } from './message-record.ts';

const mail = (id: string, preview: string): MailMessage => ({
  id,
  conversationId: 'conv-1',
  subject: 'Page changed',
  received: `2027-01-03T09:00:0${id.slice(1)}Z`,
  hasAttachments: false,
  from: { name: 'Wiki', address: 'wiki@contoso.com' },
  to: [],
  isDeleted: false,
  preview,
});

const threadOf = (...mails: ReadonlyArray<MailMessage>): ThreadRecord => ({
  folder: 'f',
  conversationIds: ['conv-1'],
  file: 'threads/f/note.md',
  messageIds: mails.map(({ id }) => id),
  lastMessage: '',
  attachments: [],
  inlineImages: [],
  messages: mails.map((message) => messageRecordOf(message, { folder: 'Inbox', attachments: [], linked: [] })),
});

const LISTED = mail('m1', LEFT_OUT_PREVIEW);
const COPIED = mail('m2', 'Hello');

it('the row of a thread names the new mails that have no text, and a thread with none has no such field', () => {
  const [both] = threadChanges(MAILBOX_SOURCE, 't1', undefined, threadOf(LISTED, COPIED), []);
  const [one] = threadChanges(MAILBOX_SOURCE, 't1', threadOf(LISTED), threadOf(LISTED, COPIED), []);

  expect(both).toMatchObject({ newMessageIds: ['m1', 'm2'], leftOutMessageIds: ['m1'] });
  expect(one).not.toHaveProperty('leftOutMessageIds');
  const line = changeLine('2027-01-03T10:00:00Z', { sourceKind: 'mailbox', source: 'Mailbox', key: 't1', kind: 'added', what: [], who: 'other', leftOutMessageIds: ['m1'] });
  expect(JSON.parse(line)).toMatchObject({ left_out_message_ids: ['m1'] });
});

it('the text that comes after an undo is no change of a mail', () => {
  expect(threadChanges(MAILBOX_SOURCE, 't1', threadOf(LISTED), threadOf(mail('m1', 'Now with text')), [])).toStrictEqual([]);
});

it('the message index marks the mail with no text, and only that one', () => {
  const rows = messageRows(withThread(emptyMailboxState(), 't1', threadOf(LISTED, COPIED)), 'UTC');

  expect(rows[0]).toMatchObject({ message_id: 'm1', subject: 'Page changed', from_email: 'wiki@contoso.com', left_out: true, preview: '(left out: text not copied)' });
  expect(rows[1]).not.toHaveProperty('left_out');
});

it('a mail that only starts with the words for a mail left out is not taken for one', () => {
  const pretends = mail('m1', ` ${LEFT_OUT_PREVIEW}\n`);

  expect(isLeftOut(messageRecordOf(asCopied(pretends), { folder: '', attachments: [], linked: [] }))).toBe(false);
  expect(asCopied(pretends)).toEqual({ ...pretends, preview: '' });
  expect(asCopied(COPIED)).toBe(COPIED);
});
