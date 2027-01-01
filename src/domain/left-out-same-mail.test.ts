import { expect, it } from 'bun:test';
import { leavesOut } from './left-out-mail.ts';
import type { LeftOutRule } from './left-out-mail.ts';
import type { MailMessage } from './mail-message.ts';
import type { ThreadRecord } from './mail-state.ts';
import { messageRecordOf } from './message-record.ts';
import type { MessageRecord } from './message-record.ts';

const rule: LeftOutRule = { entries: [{ kind: 'sender', address: 'wiki@contoso.com', since: '' }], isKnown: true };

const mail = (over: Partial<MailMessage> = {}): MailMessage => ({
  id: 'm1',
  conversationId: 'conv-1',
  subject: 'Page changed',
  received: '2027-01-03T09:00:00Z',
  hasAttachments: false,
  from: { name: 'Wiki', address: 'wiki@contoso.com' },
  to: [],
  isDeleted: false,
  ...over,
});

const recordOf = (message: MailMessage): MessageRecord => messageRecordOf(message, { folder: '', attachments: [], linked: [] });

const threadOf = (...mails: ReadonlyArray<MailMessage>): ThreadRecord => ({
  folder: 'f',
  conversationIds: ['conv-1'],
  file: 'threads/f/note.md',
  messageIds: mails.map(({ id }) => id),
  lastMessage: '2027-01-03T09:00:00Z',
  attachments: [],
  inlineImages: [],
  messages: mails.map(recordOf),
});

it('a mail with no Message-ID that moved keeps its text: its sender, its time and its subject are the same', () => {
  const held = threadOf(mail());

  expect(leavesOut(rule, 't', held, mail({ id: 'moved' }))).toBe(false);
  expect(leavesOut(rule, 't', held, mail({ id: 'moved', internetMessageId: '<a@contoso.com>' }))).toBe(true);
  expect(leavesOut(rule, 't', held, mail({ id: 'other', received: '2027-01-03T09:00:01Z' }))).toBe(true);
  expect(leavesOut(rule, 't', held, mail({ id: 'other', subject: 'Page deleted' }))).toBe(true);
  expect(leavesOut(rule, 't', threadOf(mail({ from: undefined })), mail({ id: 'other' }))).toBe(true);
});

it('two mails with two Message-IDs are two mails, whatever else is the same', () => {
  expect(leavesOut(rule, 't', threadOf(mail({ internetMessageId: '<a@contoso.com>' })), mail({ id: 'm2', internetMessageId: '<b@contoso.com>' }))).toBe(true);
});
