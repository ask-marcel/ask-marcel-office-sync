import { comesFrom, isCovered, sameEntry } from '../domain/left-out-mail.ts';
import type { LeftOutEntry } from '../domain/left-out-mail.ts';
import type { HeldMails, LeaveOutDone, WrittenTo } from '../domain/leave-out-done.ts';
import type { LeaveOutWord } from '../domain/leave-out-word.ts';
import { parseMailboxState } from '../domain/mail-state.ts';
import type { MailboxState } from '../domain/mail-state.ts';
import { isLeftOut } from '../domain/message-record.ts';
import type { MessageRecord } from '../domain/message-record.ts';
import type { Result } from '../domain/result.ts';
import { err, ok } from '../domain/result.ts';
import { compareText } from '../domain/utilities/compare-text.ts';
import { dayIn } from '../domain/zoned-day.ts';
import type { HoldStore } from './hold-store.ts';
import type { LeftOutStore } from './left-out-store.ts';
import type { Clock } from './ports/clock.ts';
import type { Files } from './ports/files.ts';
import type { StepError } from './ports/step-error.ts';
import type { Wait } from './ports/wait.ts';
import { readState } from './state-file.ts';
import { mailStatePath } from './sync-mailbox.ts';

export type LeaveOutDeps = {
  readonly files: Pick<Files, 'readText'>;
  readonly store: LeftOutStore;
  // Holds the lock of the list, not the one of the store: an update that runs does not stop this command.
  readonly hold: HoldStore;
  readonly wait: Wait;
  readonly clock: Clock;
  readonly kbRoot: string;
  readonly timezone: string;
};

export type LeaveOutInput = { readonly word?: LeaveOutWord; readonly undo: boolean };

// Why nothing was written: the words name nothing that can be left out, a file cannot be read or written, or another command holds the
// list for too long.
export type LeaveOutRefusal = { readonly kind: 'refused' | 'stopped' | 'held'; readonly message: string };

export type LeaveOutMail = (input: LeaveOutInput) => Promise<Result<LeaveOutDone, LeaveOutRefusal>>;

type Held = { readonly threadId: string; readonly message: MessageRecord };

const refused = (message: string): Result<never, LeaveOutRefusal> => err({ kind: 'refused', message });

const stopped = ({ message }: Pick<StepError, 'message'>): Result<never, LeaveOutRefusal> => err({ kind: 'stopped', message });

const mailsOf = (state: MailboxState | undefined): ReadonlyArray<Held> =>
  Object.entries(state?.threads ?? {}).flatMap(([threadId, { messages = [] }]) => messages.map((message) => ({ threadId, message })));

const isOf = (entry: LeftOutEntry, { threadId, message }: Held): boolean => (entry.kind === 'sender' ? comesFrom(message, entry.address) : threadId === entry.threadId);

const heldOf = (state: MailboxState | undefined, entry: LeftOutEntry): HeldMails => {
  const own = mailsOf(state).filter((held) => isOf(entry, held));
  const listed = own.filter(({ message }) => isLeftOut(message)).length;
  return { withText: own.length - listed, listed };
};

const writtenTo = (state: MailboxState, entry: LeftOutEntry, zone: string): WrittenTo => {
  if (entry.kind === 'conversation') return { count: 0, last: '' };
  const own = new Set(state.ownAddresses.map((address) => address.toLowerCase()));
  const sent = mailsOf(state).flatMap(({ message }) => {
    const isSent = !message.draft && own.has(message.from?.address.toLowerCase() ?? '');
    return isSent && [...message.to, ...message.cc].some(({ address }) => address.toLowerCase() === entry.address) ? [message.received] : [];
  });
  const last = sent.toSorted(compareText).at(-1);
  return { count: sent.length, last: last === undefined ? '' : dayIn(last, zone) };
};

// The thread of a word: one that the copy has, or one that still waits to be written.
const threadOf = (state: MailboxState | undefined, word: Exclude<LeaveOutWord, { readonly kind: 'address' }>): string | undefined => {
  if (word.kind === 'mail') return mailsOf(state).find(({ message }) => message.id === word.id || message.internetMessageId === word.id)?.threadId;
  const isHeld = state?.threads[word.threadId] !== undefined || Object.values(state?.conversations ?? {}).some(({ threadId }) => threadId === word.threadId);
  return isHeld ? word.threadId : undefined;
};

const subjectOf = (state: MailboxState, threadId: string): string => state.threads[threadId]?.subject ?? state.titles[threadId] ?? '';

const entryFor = (state: MailboxState, word: LeaveOutWord, since: string): Result<LeftOutEntry, LeaveOutRefusal> => {
  if (word.kind === 'address') {
    const isOwn = state.ownAddresses.some((address) => address.toLowerCase() === word.address);
    return isOwn ? refused(`${word.address} is your own address: nothing was changed`) : ok({ kind: 'sender', address: word.address, since });
  }
  const threadId = threadOf(state, word);
  if (threadId === undefined) return refused('the copy has no such conversation: give the thread_id of its note, or the id of one of its mails. Nothing was changed');
  return ok({ kind: 'conversation', threadId, subject: subjectOf(state, threadId), since });
};

// The entry that a word names in the list. A conversation that the copy has no more still goes out by its thread id.
const namedIn = (entries: ReadonlyArray<LeftOutEntry>, state: MailboxState | undefined, word: LeaveOutWord): LeftOutEntry | undefined => {
  if (word.kind === 'address') return entries.find((entry) => entry.kind === 'sender' && entry.address === word.address);
  const threadId = word.kind === 'thread' ? word.threadId : threadOf(state, word);
  return entries.find((entry) => entry.kind === 'conversation' && entry.threadId === threadId);
};

type Known = { readonly entries: ReadonlyArray<LeftOutEntry>; readonly state: MailboxState | undefined };

// What the command says, and the list that it has to write first. No list: there is nothing to change.
type Plan = { readonly done: LeaveOutDone; readonly list?: ReadonlyArray<LeftOutEntry> };

const takeBack = ({ entries, state }: Known, word: LeaveOutWord): Plan => {
  const entry = namedIn(entries, state, word);
  if (entry === undefined) return { done: { kind: 'not-left-out' } };
  const left = entries.filter((one) => one !== entry);
  // A mail of this sender in a conversation that is left out too still gets no text.
  const owed = mailsOf(state).filter((held) => isOf(entry, held) && isLeftOut(held.message) && !isCovered({ entries: left }, held.threadId, held.message));
  return { done: { kind: 'undone', entry, owed: owed.length }, list: left };
};

const leaveOut = (deps: LeaveOutDeps, { entries, state }: Known, word: LeaveOutWord): Result<Plan, LeaveOutRefusal> => {
  if (state === undefined) return refused(`there is no mailbox in ${deps.kbRoot} yet: sync it first, or give its folder with --out`);
  const asked = entryFor(state, word, dayIn(deps.clock.nowIso(), deps.timezone));
  if (!asked.ok) return asked;
  const before = entries.find((entry) => sameEntry(entry, asked.value));
  const entry = before ?? asked.value;
  const done: LeaveOutDone = { kind: 'left-out', entry, isNew: before === undefined, held: heldOf(state, entry), writtenTo: writtenTo(state, entry, deps.timezone) };
  return ok(before === undefined ? { done, list: [...entries, entry] } : { done });
};

const HOLD_TRIES = 20;
const BETWEEN_TRIES_MS = 250;

// The other one is the same command on the same list, which needs it for a moment only. Windows can also refuse to make a file at the
// moment in which another process deletes it, so a lock that cannot be made is tried again too.
const holding = async <T>(deps: LeaveOutDeps, work: () => Promise<T>, triesLeft = HOLD_TRIES): Promise<Result<T, LeaveOutRefusal>> => {
  const held = await deps.hold('leave-out', work);
  if (held.ok) return held;
  if (triesLeft === 1) return err({ kind: held.error.kind === 'held' ? 'held' : 'stopped', message: held.error.message });
  await deps.wait(BETWEEN_TRIES_MS);
  return holding(deps, work, triesLeft - 1);
};

// The list is read again here: another command can have changed it since.
const changeList = async (
  { store }: LeaveOutDeps,
  planOf: (entries: ReadonlyArray<LeftOutEntry>) => Result<Plan, LeaveOutRefusal>
): Promise<Result<LeaveOutDone, LeaveOutRefusal>> => {
  const now = await store.load();
  if (!now.ok) return stopped(now.error);
  const plan = planOf(now.value);
  if (!plan.ok) return plan;
  const { done, list } = plan.value;
  const saved = list === undefined ? ok(undefined) : await store.save(list);
  return saved.ok ? ok(done) : stopped(saved.error);
};

// Changes the list and nothing else. It asks Microsoft 365 nothing: what it says of the mails is what the copy has of them.
export const createLeaveOutMail =
  (deps: LeaveOutDeps): LeaveOutMail =>
  async ({ word, undo }) => {
    const listed = await deps.store.load();
    if (!listed.ok) return stopped(listed.error);
    const path = mailStatePath(deps.kbRoot);
    const faults: string[] = [];
    const held = await readState(deps.files, path, parseMailboxState, ({ message }) => faults.push(message));
    if (!held.ok) return stopped(held.error);
    if (faults.length > 0) return stopped({ message: `${path} is damaged (${faults.join()}). Nothing was changed. Run ask-marcel-office-sync update first, then try again.` });
    const state = held.value;
    if (word === undefined) return ok({ kind: 'list', entries: listed.value.map((entry) => ({ entry, held: heldOf(state, entry) })) });
    const planOf = (entries: ReadonlyArray<LeftOutEntry>): Result<Plan, LeaveOutRefusal> =>
      undo ? ok(takeBack({ entries, state }, word)) : leaveOut(deps, { entries, state }, word);
    // Planned before the lock too, so a command that changes nothing makes no file, and no folder that was not there.
    const first = planOf(listed.value);
    if (!first.ok) return first;
    if (first.value.list === undefined) return ok(first.value.done);
    const changed = await holding(deps, async () => changeList(deps, planOf));
    return changed.ok ? changed.value : changed;
  };
