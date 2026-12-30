import type { MailMessage } from '../domain/mail-message.ts';
import type { Result } from '../domain/result.ts';
import { ok } from '../domain/result.ts';
import { dayOfRun } from '../domain/retry-policy.ts';
import type { ThreadPart } from '../domain/thread.ts';
import { openKeptMessages, unfinishedFolder } from './kept-messages.ts';
import type { KeptMessages, KeptText } from './kept-messages.ts';
import type { Clock } from './ports/clock.ts';
import type { Files, RemoveFolder } from './ports/files.ts';
import type { Logger } from './ports/logger.ts';
import type { MailReaderError, MessageText, ThreadReader } from './ports/mail-reader.ts';
import type { Progress } from './ports/progress.ts';
import { pointsSomewhere } from './thread-links.ts';

export type ReadMessagesDeps = {
  readonly reader: ThreadReader;
  readonly files: Files;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly progress: Progress;
  readonly mailboxRoot: string;
  // What takes away the kept messages of a conversation that need not be kept any more. Absent, they stay.
  readonly forget?: RemoveFolder;
  // The version of the library that converts: a new one tries the messages again that got only their plain text.
  readonly library?: string;
};

export type ReadMessagesInput = {
  readonly threadId: string;
  readonly label: string;
  // Says that this conversation has had its time in this run. What was read of it is kept, and the next run goes on from there.
  // Absent, it is read to its end.
  readonly isOver?: () => boolean;
};

export type ReadMessages =
  | { readonly kind: 'read'; readonly parts: ReadonlyArray<ThreadPart>; readonly simple: ReadonlyArray<SimpleMessage>; readonly reader: ThreadReader }
  | { readonly kind: 'unfinished'; readonly read: number; readonly total: number };

// How a run names a conversation that it did not read to its end.
export const unfinishedReason = (read: number, total: number): string =>
  `${read} of ${total} messages are read, and its note is not written yet, because its time in this run was over: the next run goes on from there`;

// A message of which the note has only the plain text.
export type SimpleMessage = { readonly message: MailMessage; readonly why: string };

// A conversation that takes longer than this to read is a slow one: from then on each message is kept as soon as it is read. Most
// conversations take less, and need no file for each of their messages.
const SLOW_FROM_MS = 20_000;

// From this many messages on, a conversation says where it is from its first message on.
const MANY = 20;

// A message with only its plain text is tried again after a week, and at once with a new version of the library.
const TRY_AGAIN_MS = 7 * 86_400_000;

export const isDueAgain = ({ day, library }: { readonly day: string; readonly library: string }, now: string, current: string): boolean =>
  library !== current || Date.parse(now) - Date.parse(day) >= TRY_AGAIN_MS;

type Reading = { readonly deps: ReadMessagesDeps; readonly input: ReadMessagesInput; readonly kept: KeptMessages; readonly says: (what: string, at: number) => void };

type Texts = { readonly texts: Map<string, KeptText>; readonly failed?: MailReaderError; readonly isWhole: boolean };

const libraryOf = ({ library = '' }: ReadMessagesDeps): string => library;

const asKept = (deps: ReadMessagesDeps, given: MessageText): KeptText =>
  typeof given === 'string' ? { text: given } : { text: given.text, simple: { why: given.simple, day: dayOfRun(deps.clock.nowIso()), library: libraryOf(deps) } };

// What this run read and did not keep yet, a draft apart: its text can still change.
type Unkept = { readonly add: (messageId: string, text: KeptText) => void; readonly keepAll: () => Promise<void> };

const createUnkept = (kept: KeptMessages): Unkept => {
  const waiting = new Map<string, KeptText>();
  return {
    add: (messageId, text) => waiting.set(messageId, text),
    keepAll: async () => {
      for (const [messageId, text] of waiting) await kept.keepText(messageId, text);
      waiting.clear();
    },
  };
};

// How the read of one message went on: it has its text, the time is over, or Microsoft refused it.
type Went = 'on' | 'over' | MailReaderError;

const createTextReader = ({ deps, input, kept, says }: Reading, texts: Map<string, KeptText>): ((message: MailMessage, at: number) => Promise<Went>) => {
  const now = (): number => Date.parse(deps.clock.nowIso());
  const [from, unkept] = [now(), createUnkept(kept)];
  let isAnyNew = false;
  // A message that was tried again in vain says that the others like it still take too long: they wait another week too.
  let isTriedInVain = false;
  const isDue = ({ simple }: KeptText): boolean => simple !== undefined && isDueAgain(simple, deps.clock.nowIso(), libraryOf(deps));
  const heldOf = async (messageId: string): Promise<KeptText | undefined> => {
    const before = await kept.textOf(messageId);
    if (before?.simple === undefined || !isDue(before)) return before;
    if (!isTriedInVain) return undefined;
    const renewed = asKept(deps, { text: before.text, simple: before.simple.why });
    await kept.keepText(messageId, renewed);
    return renewed;
  };
  const readNow = async (message: MailMessage): Promise<Went> => {
    const body = await deps.reader.messageMarkdown(message.id);
    if (!body.ok) return body.error;
    const text = asKept(deps, body.value);
    isAnyNew = true;
    isTriedInVain ||= text.simple !== undefined;
    texts.set(message.id, text);
    if (message.isDraft !== true) unkept.add(message.id, text);
    if (kept.isSlow() || now() - from >= SLOW_FROM_MS) await unkept.keepAll();
    return 'on';
  };
  return async (message, at) => {
    const held = await heldOf(message.id);
    if (held !== undefined) {
      texts.set(message.id, held);
      return 'on';
    }
    // One message at least is read in each run, so each run brings the conversation nearer to its end.
    if (isAnyNew && input.isOver?.() === true) {
      await unkept.keepAll();
      return 'over';
    }
    says('reading', at);
    return readNow(message);
  };
};

// The text of each message. Once the conversation is slow, all that was read is kept.
const readTexts = async (reading: Reading, messages: ReadonlyArray<MailMessage>): Promise<Texts> => {
  const texts = new Map<string, KeptText>();
  const readText = createTextReader(reading, texts);
  for (const [at, message] of messages.entries()) {
    const went = await readText(message, at);
    if (went === 'over') return { texts, isWhole: false };
    if (went !== 'on') return { texts, isWhole: false, failed: went };
  }
  return { texts, isWhole: true };
};

// The same reader, which asks for what a message carries one time in the life of a slow conversation: the library reads the whole
// message again for its links.
const rememberingReader = (reader: ThreadReader, kept: KeptMessages, drafts: ReadonlySet<string>): ThreadReader => ({
  ...reader,
  attachments: async (messageId) => {
    const before = await kept.filesOf(messageId);
    if (before !== undefined) return ok(before.attachments);
    const listed = await reader.attachments(messageId);
    if (listed.ok && !drafts.has(messageId)) await kept.keepFiles(messageId, { attachments: listed.value });
    return listed;
  },
  sharepointLinks: async (messageId) => {
    const before = await kept.filesOf(messageId);
    if (before?.links !== undefined) return ok(before.links);
    const found = await reader.sharepointLinks(messageId);
    const links = found.ok ? found.value.filter((link) => 'itemId' in link) : [];
    if (found.ok && before !== undefined && links.length === found.value.length) await kept.keepFiles(messageId, { ...before, links });
    return found;
  },
});

// Lists what each message of a slow conversation carries, before anything is written. False: its time is over.
const listFiles = async ({ input, kept, says }: Reading, reader: ThreadReader, parts: ReadonlyArray<ThreadPart>): Promise<boolean> => {
  for (const [at, { message, body }] of parts.entries()) {
    const before = await kept.filesOf(message.id);
    const isListed = before !== undefined && (before.links !== undefined || !pointsSomewhere(body));
    if (isListed || message.isDraft === true) continue;
    if (input.isOver?.() === true) return false;
    says('looking for the files of', at);
    await reader.attachments(message.id);
    if (pointsSomewhere(body)) await reader.sharepointLinks(message.id);
  }
  return true;
};

export const readMessages = async (deps: ReadMessagesDeps, input: ReadMessagesInput, messages: ReadonlyArray<MailMessage>): Promise<Result<ReadMessages, MailReaderError>> => {
  const kept = await openKeptMessages(deps, unfinishedFolder(deps.mailboxRoot, input.threadId));
  const total = messages.length;
  const says = (what: string, at: number): void => {
    if (kept.isSlow() || total >= MANY) deps.progress.detail(input.label, `${what} message ${at + 1} of ${total}`);
  };
  const reading: Reading = { deps, input, kept, says };
  const { texts, isWhole, failed } = await readTexts(reading, messages);
  if (failed !== undefined) return { ok: false, error: failed };
  const read = messages.flatMap((message) => {
    const text = texts.get(message.id);
    return text === undefined ? [] : [{ message, text }];
  });
  if (!isWhole) return ok({ kind: 'unfinished', read: read.length, total });
  const parts = read.map(({ message, text }) => ({ message, body: text.text }));
  const simple = read.flatMap(({ message, text }) => (text.simple === undefined ? [] : [{ message, why: text.simple.why }]));
  if (!kept.isSlow()) return ok({ kind: 'read', parts, simple, reader: deps.reader });
  const reader = rememberingReader(deps.reader, kept, new Set(messages.filter((message) => message.isDraft === true).map((message) => message.id)));
  if (!(await listFiles(reading, reader, parts))) return ok({ kind: 'unfinished', read: total, total });
  await kept.onlyFor(messages.map((message) => message.id));
  return ok({ kind: 'read', parts, simple, reader });
};
