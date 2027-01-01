import { expect, it } from 'bun:test';
import { leavesOut, withListed } from './left-out-mail.ts';
import type { LeftOutRule } from './left-out-mail.ts';
import type { MailMessage } from './mail-message.ts';
import type { ThreadRecord } from './mail-state.ts';
import { LEFT_OUT_PREVIEW, messageRecordOf } from './message-record.ts';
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

it('a mail is added to the record in its place, and the last message is the newest', () => {
  const held = threadOf(mail(), mail({ id: 'm3', received: '2027-01-05T09:00:00Z' }));
  const between = recordOf(mail({ id: 'm2', received: '2027-01-04T09:00:00Z' }));
  const added = withListed(held, [between]);

  expect(added?.messages?.map(({ id }) => id)).toEqual(['m1', 'm2', 'm3']);
  expect(added?.messageIds).toEqual(['m1', 'm3', 'm2']);
  expect(added?.lastMessage).toBe('2027-01-04T09:00:00Z');
  expect(withListed({ ...held, lastMessage: '2027-01-05T09:00:00Z' }, [between])?.lastMessage).toBe('2027-01-05T09:00:00Z');
});

it('a mail that the record holds, also under the id of before a move, is not added again', () => {
  const held = threadOf(mail({ internetMessageId: '<a@contoso.com>' }));

  expect(withListed(held, [recordOf(mail({ id: 'moved', internetMessageId: '<a@contoso.com>' }))])).toBeUndefined();
  expect(withListed(held, [])).toBeUndefined();
  expect(withListed({ ...held, messages: undefined }, [recordOf(mail({ id: 'm2' }))])).toBeUndefined();
});

it('of two copies of one mail, as of a mail that you sent to yourself, each keeps its own state', () => {
  const copies = threadOf(mail({ internetMessageId: '<a@contoso.com>' }), mail({ id: 'm2', internetMessageId: '<a@contoso.com>', preview: LEFT_OUT_PREVIEW }));

  expect(leavesOut(rule, 't', copies, mail({ id: 'm1', internetMessageId: '<a@contoso.com>' }))).toBe(false);
  expect(leavesOut(rule, 't', copies, mail({ id: 'm2', internetMessageId: '<a@contoso.com>' }))).toBe(true);
});

it('in a thread of many mails, one that the record holds by its id is not added again, whatever changed on it', () => {
  const held = threadOf(mail(), mail({ id: 'm2', received: '2027-01-04T09:00:00Z' }));

  expect(withListed(held, [recordOf(mail({ id: 'm2', received: '2027-01-04T09:00:00Z', subject: 'New subject' }))])).toBeUndefined();
});
