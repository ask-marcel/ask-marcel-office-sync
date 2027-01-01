import { expect, it } from 'bun:test';
import { LEFT_OUT_UNKNOWN, NOTHING_LEFT_OUT, threadsOwedText } from './left-out-mail.ts';
import type { LeftOutRule } from './left-out-mail.ts';
import type { ThreadRecord } from './mail-state.ts';
import { LEFT_OUT_PREVIEW, messageRecordOf } from './message-record.ts';

const threadOf = (...previews: ReadonlyArray<string>): ThreadRecord => ({
  folder: 'f',
  conversationIds: [],
  file: 'threads/f/n.md',
  messageIds: [],
  lastMessage: '',
  attachments: [],
  inlineImages: [],
  messages: previews.map((preview, at) =>
    messageRecordOf(
      {
        id: `m${at}`,
        conversationId: 'c',
        subject: 's',
        received: '',
        hasAttachments: false,
        from: { name: 'Wiki', address: 'wiki@contoso.com' },
        to: [],
        isDeleted: false,
        preview,
      },
      { folder: '', attachments: [], linked: [] }
    )
  ),
});

const old: ThreadRecord = { ...threadOf(), messages: undefined };
const threads = { z: threadOf(LEFT_OUT_PREVIEW), b: threadOf('Hello', LEFT_OUT_PREVIEW), a: threadOf('Hello'), old };
const copy = { threads, pending: [], retry: {} };

it('a thread with one mail or more that has no text is owed it, when nothing leaves it out any more', () => {
  expect(threadsOwedText(copy, NOTHING_LEFT_OUT)).toEqual(['b', 'z']);
});

it('a mail that is still left out is not owed its text, and nothing is while the list cannot be read', () => {
  const rule: LeftOutRule = { entries: [{ kind: 'conversation', threadId: 'b', subject: '', since: '' }], isKnown: true };

  expect(threadsOwedText(copy, rule)).toEqual(['z']);
  expect(threadsOwedText(copy, LEFT_OUT_UNKNOWN)).toStrictEqual([]);
});

it('a thread that waits already, or that failed before, keeps its turn and its tries', () => {
  expect(threadsOwedText({ ...copy, pending: ['z'] }, NOTHING_LEFT_OUT)).toEqual(['b']);
  expect(threadsOwedText({ ...copy, retry: { b: { attempts: 1, reason: 'x' } } }, NOTHING_LEFT_OUT)).toEqual(['z']);
});
