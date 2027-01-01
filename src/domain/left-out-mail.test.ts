import { describe, expect, it } from 'bun:test';
import { LEFT_OUT_UNKNOWN, NOTHING_LEFT_OUT, isCovered, leavesOut, parseLeftOut, sameEntry, serializeLeftOut } from './left-out-mail.ts';
import type { LeftOutEntry, LeftOutRule } from './left-out-mail.ts';
import type { MailMessage } from './mail-message.ts';
import type { ThreadRecord } from './mail-state.ts';
import { LEFT_OUT_PREVIEW, messageRecordOf } from './message-record.ts';

const WIKI: LeftOutEntry = { kind: 'sender', address: 'wiki@contoso.com', since: '2027-01-01' };
const TALK: LeftOutEntry = { kind: 'conversation', threadId: 'ca0df2c95a', subject: 'Weekly numbers', since: '2027-01-02' };
const rule = (...entries: ReadonlyArray<LeftOutEntry>): LeftOutRule => ({ entries, isKnown: true });

const mail = (over: Partial<MailMessage> = {}): MailMessage => ({
  id: 'm1',
  conversationId: 'conv-1',
  subject: 'Page changed',
  received: '2027-01-03T09:00:00Z',
  hasAttachments: false,
  from: { name: 'Wiki', address: 'Wiki@Contoso.com' },
  to: [],
  isDeleted: false,
  ...over,
});

const threadWith = (messages: ReadonlyArray<MailMessage>, hasRecords = true): ThreadRecord => ({
  folder: 'f',
  conversationIds: ['conv-1'],
  file: 'threads/f/note.md',
  messageIds: messages.map(({ id }) => id),
  lastMessage: '',
  attachments: [],
  inlineImages: [],
  ...(hasRecords ? { messages: messages.map((message) => messageRecordOf(message, { folder: '', attachments: [], linked: [] })) } : {}),
});

describe('the file of what was left out', () => {
  it('reads back what was written, in its order', () => {
    const text = serializeLeftOut([WIKI, TALK]);

    expect(parseLeftOut(text)).toEqual({ ok: true, value: [WIKI, TALK] });
    expect(JSON.parse(text)).toEqual({
      version: 1,
      left_out: [
        { kind: 'sender', address: 'wiki@contoso.com', since: '2027-01-01' },
        { kind: 'conversation', thread_id: 'ca0df2c95a', subject: 'Weekly numbers', since: '2027-01-02' },
      ],
    });
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "version": 1');
  });

  it('takes an address in small letters, and a day or a subject that is missing as none', () => {
    const text = JSON.stringify({
      version: 1,
      left_out: [
        { kind: 'sender', address: 'Wiki@Contoso.com' },
        { kind: 'conversation', thread_id: 'ca0df2c95a', subject: 7 },
      ],
    });

    expect(parseLeftOut(text)).toEqual({
      ok: true,
      value: [
        { ...WIKI, since: '' },
        { ...TALK, subject: '', since: '' },
      ],
    });
  });

  for (const [what, text] of [
    ['no JSON', '{'],
    ['a text', '"wiki@contoso.com"'],
    ['nothing', 'null'],
    ['no version', '{"left_out":[]}'],
    ['an older version', '{"version":0,"left_out":[]}'],
    ['no list', '{"version":1,"left_out":{}}'],
  ] as const)
    it(`is damaged when it is ${what}`, () => expect(parseLeftOut(text)).toEqual({ ok: false, error: { kind: 'damaged', message: 'it is no list' } }));

  for (const entry of [
    null,
    'x',
    { kind: 'sender' },
    { kind: 'sender', address: '' },
    { kind: 'conversation', address: 'a@b.c' },
    { kind: 'group', address: 'a@b.c', thread_id: 'x' },
  ])
    it(`is damaged with the entry ${JSON.stringify(entry)}, also beside a good one`, () => {
      const text = JSON.stringify({ version: 1, left_out: [{ kind: 'sender', address: 'wiki@contoso.com' }, entry] });

      expect(parseLeftOut(text)).toEqual({ ok: false, error: { kind: 'damaged', message: 'one entry has no known form' } });
    });

  it('of a newer version is not damaged', () => {
    expect(parseLeftOut('{"version":2,"senders":[]}')).toEqual({ ok: false, error: { kind: 'newer', message: 'version 2' } });
  });
});

describe('which mails are left out', () => {
  it('each mail of the sender, in every conversation and whatever the letters of the address', () => {
    expect(leavesOut(rule(WIKI), 'thread-1', undefined, mail())).toBe(true);
    expect(leavesOut(rule(WIKI), 'thread-1', undefined, mail({ from: { name: 'Jane', address: 'jane@contoso.com' } }))).toBe(false);
    expect(leavesOut(rule(WIKI), 'thread-1', undefined, mail({ from: undefined }))).toBe(false);
  });

  it('each mail of the conversation, whoever wrote it, and no mail of another one', () => {
    expect(leavesOut(rule(WIKI, TALK), 'ca0df2c95a', undefined, mail({ from: undefined }))).toBe(true);
    expect(leavesOut(rule(TALK), 'thread-1', undefined, mail())).toBe(false);
    expect(leavesOut(NOTHING_LEFT_OUT, 'ca0df2c95a', undefined, mail())).toBe(false);
  });

  it('not a mail whose text the copy has, also after a move to another folder gave it a new id', () => {
    const before = threadWith([mail({ internetMessageId: '<a@contoso.com>' })]);

    expect(leavesOut(rule(WIKI), 'thread-1', before, mail())).toBe(false);
    expect(leavesOut(rule(WIKI), 'thread-1', before, mail({ id: 'm1-moved', internetMessageId: '<a@contoso.com>' }))).toBe(false);
    expect(leavesOut(rule(WIKI), 'thread-1', before, mail({ id: 'm2', internetMessageId: '<b@contoso.com>' }))).toBe(true);
  });

  it('a mail with no Message-ID is not taken for another one with none that came later', () => {
    expect(leavesOut(rule(WIKI), 'thread-1', threadWith([mail()]), mail({ id: 'm2', received: '2027-01-04T09:00:00Z' }))).toBe(true);
  });

  it('not a mail of a thread that an old version wrote, which knows its mails by their id only', () => {
    const before = threadWith([mail()], false);

    expect(leavesOut(rule(WIKI), 'thread-1', before, mail())).toBe(false);
    expect(leavesOut(rule(WIKI), 'thread-1', before, mail({ id: 'm2' }))).toBe(true);
  });

  it('a mail listed before stays so while it is left out, and gets its text when nothing leaves it out', () => {
    const before = threadWith([mail({ preview: LEFT_OUT_PREVIEW })]);

    expect(leavesOut(rule(WIKI), 'thread-1', before, mail())).toBe(true);
    expect(leavesOut(NOTHING_LEFT_OUT, 'thread-1', before, mail())).toBe(false);
  });

  it('while the list cannot be read, a mail listed before stays so and a new one gets its text', () => {
    const before = threadWith([mail({ preview: LEFT_OUT_PREVIEW })]);

    expect(leavesOut(LEFT_OUT_UNKNOWN, 'thread-1', before, mail())).toBe(true);
    expect(leavesOut(LEFT_OUT_UNKNOWN, 'thread-1', before, mail({ id: 'm2', received: '2027-01-04T09:00:00Z' }))).toBe(false);
  });
});

it('two entries are one when they name the same sender, or the same conversation', () => {
  expect(sameEntry(WIKI, { ...WIKI, since: '2026-01-01' })).toBe(true);
  expect(sameEntry(WIKI, { ...WIKI, address: 'other@contoso.com' })).toBe(false);
  expect(sameEntry(TALK, { ...TALK, subject: 'x' })).toBe(true);
  expect(sameEntry(TALK, { ...TALK, threadId: 'ffffffffff' })).toBe(false);
  expect([sameEntry(WIKI, TALK), sameEntry(TALK, WIKI)]).toEqual([false, false]);
  expect(isCovered({ entries: [TALK, WIKI] }, 'thread-1', mail())).toBe(true);
});
