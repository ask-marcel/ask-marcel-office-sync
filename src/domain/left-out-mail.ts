import type { MailMessage } from './mail-message.ts';
import type { MailboxState, ThreadRecord } from './mail-state.ts';
import { isLeftOut, mailKey } from './message-record.ts';
import type { MessageRecord } from './message-record.ts';
import type { Result } from './result.ts';
import { err, ok } from './result.ts';
import { compareText } from './utilities/compare-text.ts';
import { parseJson } from './utilities/parse-json.ts';

// The senders and the conversations of which the person wants no text in the copy. Each new mail of them stays listed with its
// sender, its subject and its date. A file of its own: an older version of this tool keeps what it does not know, and drops it in a state.
export const LEFT_OUT_FILE = '.left-out.json';
// Held while the list is read and written again, so of two commands at the same moment the second one sees what the first one wrote.
export const LEFT_OUT_LOCK = '.left-out.lock';
const VERSION = 1;

// `since` is the day the person asked for it. The address is in lower case.
export type LeftOutEntry =
  | { readonly kind: 'sender'; readonly address: string; readonly since: string }
  | { readonly kind: 'conversation'; readonly threadId: string; readonly subject: string; readonly since: string };

export type LeftOutError = { readonly kind: 'damaged' | 'newer'; readonly message: string };

// What a run knows of the list. `isKnown` is false when the file is there and cannot be read.
export type LeftOutRule = { readonly entries: ReadonlyArray<LeftOutEntry>; readonly isKnown: boolean };

export const NOTHING_LEFT_OUT: LeftOutRule = { entries: [], isKnown: true };
export const LEFT_OUT_UNKNOWN: LeftOutRule = { entries: [], isKnown: false };

const damaged = (message: string): Result<never, LeftOutError> => err({ kind: 'damaged', message });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const textAt = (raw: Record<string, unknown>, key: string): string => {
  const value = raw[key];
  return typeof value === 'string' ? value : '';
};

const entryOf = (raw: unknown): LeftOutEntry | undefined => {
  if (!isRecord(raw)) return undefined;
  const [address, threadId, since] = [textAt(raw, 'address'), textAt(raw, 'thread_id'), textAt(raw, 'since')];
  if (raw['kind'] === 'sender' && address !== '') return { kind: 'sender', address: address.toLowerCase(), since };
  if (raw['kind'] === 'conversation' && threadId !== '') return { kind: 'conversation', threadId, subject: textAt(raw, 'subject'), since };
  return undefined;
};

// An entry in another form makes the whole list unreadable: going on without it would copy what the person left out, and say nothing.
export const parseLeftOut = (text: string): Result<ReadonlyArray<LeftOutEntry>, LeftOutError> => {
  const raw = parseJson(text);
  if (!raw.ok || !isRecord(raw.value)) return damaged('it is no list');
  const { version, left_out: list } = raw.value;
  if (typeof version === 'number' && version > VERSION) return err({ kind: 'newer', message: `version ${version}` });
  if (version !== VERSION || !Array.isArray(list)) return damaged('it is no list');
  const entries = list.map(entryOf);
  const known = entries.filter((entry) => entry !== undefined);
  return known.length === entries.length ? ok(known) : damaged('one entry has no known form');
};

const rowOf = (entry: LeftOutEntry): Readonly<Record<string, string>> =>
  entry.kind === 'sender'
    ? { kind: entry.kind, address: entry.address, since: entry.since }
    : { kind: entry.kind, thread_id: entry.threadId, subject: entry.subject, since: entry.since };

export const serializeLeftOut = (entries: ReadonlyArray<LeftOutEntry>): string => `${JSON.stringify({ version: VERSION, left_out: entries.map(rowOf) }, undefined, 2)}\n`;

export const sameEntry = (left: LeftOutEntry, right: LeftOutEntry): boolean =>
  left.kind === 'sender' ? right.kind === 'sender' && left.address === right.address : right.kind === 'conversation' && left.threadId === right.threadId;

type Sent = Pick<MessageRecord, 'from'>;

export const comesFrom = ({ from }: Sent, address: string): boolean => from?.address.toLowerCase() === address;

const covers = (entry: LeftOutEntry, threadId: string, message: Sent): boolean => (entry.kind === 'sender' ? comesFrom(message, entry.address) : entry.threadId === threadId);

export const isCovered = ({ entries }: Pick<LeftOutRule, 'entries'>, threadId: string, message: Sent): boolean => entries.some((entry) => covers(entry, threadId, message));

type Keyed = Pick<MessageRecord, 'id' | 'internetMessageId' | 'received' | 'subject' | 'from'>;

// A mail that moved has a new id and its old key. With no key on both sides, its sender, time and subject say that it is the same one.
const isSameMail = (left: Keyed, right: Keyed): boolean => {
  if (left.id === right.id) return true;
  if (mailKey(left) !== mailKey(right)) return false;
  return mailKey(left) !== '' || (left.received === right.received && left.subject === right.subject && left.from?.address === right.from?.address);
};

// How the copy holds a mail already: with its text or without, or not at all. A thread written before its mails were recorded knows
// them by id, and has their text.
const heldIn = (before: ThreadRecord | undefined, message: MailMessage): 'text' | 'no-text' | undefined => {
  const records = before?.messages ?? [];
  const keyed = { ...message, internetMessageId: message.internetMessageId ?? '' };
  const held = records.find(({ id }) => id === message.id) ?? records.find((record) => isSameMail(record, keyed));
  if (held !== undefined) return isLeftOut(held) ? 'no-text' : 'text';
  return before?.messageIds.includes(message.id) === true ? 'text' : undefined;
};

// Which mails of a thread are written without their text. What the copy has with its text stays. While the list cannot be read, a mail
// that has none stays so, and each new one gets its text: nothing may keep new mail out.
export const leavesOut = (rule: LeftOutRule, threadId: string, before: ThreadRecord | undefined, message: MailMessage): boolean => {
  const held = heldIn(before, message);
  if (held === 'text') return false;
  return rule.isKnown ? isCovered(rule, threadId, message) : held === 'no-text';
};

// The threads with a mail that has no text and that nothing leaves out any more, by key. One that waits already, or that failed
// before, has its turn and its count of tries.
export const threadsOwedText = ({ threads, pending, retry }: Pick<MailboxState, 'threads' | 'pending' | 'retry'>, rule: LeftOutRule): ReadonlyArray<string> =>
  Object.entries(threads)
    .filter(([threadId, { messages = [] }]) => rule.isKnown && messages.some((message) => isLeftOut(message) && !isCovered(rule, threadId, message)))
    .filter(([threadId]) => !pending.includes(threadId) && retry[threadId] === undefined)
    .map(([threadId]) => threadId)
    .sort(compareText);

// The thread with the mails left out that it does not hold yet, for a run in which the text of another mail was refused and the note
// was not written: each of them is still listed. Undefined when there is none to add. A thread written before its mails were recorded
// stays as it is, since a list of a few of its mails would pass for all of them.
export const withListed = (thread: ThreadRecord, listed: ReadonlyArray<MessageRecord>): ThreadRecord | undefined => {
  const { messages } = thread;
  const added = listed.filter((mail) => messages?.some((held) => isSameMail(held, mail)) === false);
  if (messages === undefined || added.length === 0) return undefined;
  return {
    ...thread,
    messages: [...messages, ...added].toSorted((left, right) => compareText(left.received, right.received)),
    messageIds: [...thread.messageIds, ...added.map(({ id }) => id)],
    lastMessage: added.reduce((last, { received }) => (received > last ? received : last), thread.lastMessage),
  };
};
