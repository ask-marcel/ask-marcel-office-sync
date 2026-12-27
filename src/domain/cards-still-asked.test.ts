import { describe, expect, it } from 'bun:test';
import { emptyChatsState } from './chat-state.ts';
import type { ChatsState, DayRecord } from './chat-state.ts';
import { cardsUnpulled, daysStillAsked, threadsStillAsked } from './cut-files.ts';
import { emptyMailboxState } from './mail-state.ts';
import type { MailboxState, ThreadRecord } from './mail-state.ts';

const T = 'kb/Mailbox/threads/t1';
const MAIL = `${T}/_attachments/Seats.csv.md`;
const LINKED = `${T}/_linked/Costs.csv.md`;
const CARDS = new Set([MAIL, LINKED]);
const PULLED = { links: { u1: 'Costs.csv' }, linkedVersions: { u1: 'v1' } };

describe('the cards of a thread that still wait for their file', () => {
  const NOW = { attachments: [MAIL], files: [LINKED], form: 99 };
  const waiting = (thread: Readonly<Record<string, unknown>>, record: Readonly<Record<string, unknown>> = {}): ReadonlyArray<string> => {
    const state = {
      ...emptyMailboxState(),
      threads: { t1: { ...NOW, ...thread } as unknown as ThreadRecord },
      attachments: { h1: { name: 'Seats.csv', primary: `${T}/_attachments/Seats.csv`, ...record } },
    } as unknown as MailboxState;
    return threadsStillAsked(state, CARDS);
  };

  it('are none when each file came', () => {
    expect(waiting(PULLED)).toStrictEqual([]);
  });

  it('are those whose file is lost', () => {
    expect(waiting(PULLED, { lost: 'busy' })).toEqual([MAIL]);
  });

  it('are the linked ones with no version on record under their own name', () => {
    expect(waiting({})).toEqual([LINKED]);
    expect(waiting({ links: { u1: 'Costs.csv' } })).toEqual([LINKED]);
    expect(waiting({ links: { u1: 'Costs.csv' }, linkedVersions: { u2: 'v1' } })).toEqual([LINKED]);
    expect(waiting({ links: { u2: 'Other.csv' }, linkedVersions: { u2: 'v1' } })).toEqual([LINKED]);
    expect(waiting({ links: { u1: 'Costs.csv', u2: 'Other.csv' }, linkedVersions: { u1: 'v1' } })).toStrictEqual([]);
  });

  it('are all while the thread waits to be written again, also one with no list of files', () => {
    expect(waiting({ ...PULLED, form: undefined })).toHaveLength(2);
    expect(waiting({ files: undefined, form: undefined })).toEqual([MAIL]);
  });
});

describe('the cards of a day of a chat that still wait for their file', () => {
  const day = (over: Readonly<Record<string, unknown>>): DayRecord => ({ hash: 'h', held: [MAIL, LINKED], ...over }) as unknown as DayRecord;
  const inChat = (one: DayRecord): ReadonlyArray<string> => daysStillAsked({ ...emptyChatsState(), chats: { c1: { days: { d1: one } } } } as unknown as ChatsState, CARDS);
  const pulled = { links: { u1: 'Costs.csv' }, versions: { u1: 'v1' } };

  it('are the linked ones that did not come, and all of a day that is not written yet', () => {
    expect(inChat(day(pulled))).toStrictEqual([]);
    expect(inChat(day({}))).toEqual([LINKED]);
    expect(inChat(day({ ...pulled, hash: '' }))).toHaveLength(2);
    expect(inChat(day({ held: undefined }))).toStrictEqual([]);
  });

  it('are only the linked ones that did not come when the day waits for another reason', () => {
    expect(cardsUnpulled(day({ hash: '' }), CARDS)).toEqual([LINKED]);
    expect(cardsUnpulled(day({ ...pulled, hash: '' }), CARDS)).toStrictEqual([]);
    expect(cardsUnpulled(day({ held: undefined }), CARDS)).toStrictEqual([]);
  });
});
