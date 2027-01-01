import type { LeftOutEntry } from '../domain/left-out-mail.ts';
import type { HeldMails, LeaveOutDone, WrittenTo } from '../domain/leave-out-done.ts';

const mails = (count: number): string => (count === 1 ? '1 mail' : `${count} mails`);

const nameOf = (entry: LeftOutEntry): string => {
  if (entry.kind === 'sender') return `mail from ${entry.address}`;
  return `the conversation ${entry.threadId} "${entry.subject === '' ? '(no subject)' : entry.subject}"`;
};

const lineOf = (entry: LeftOutEntry, { listed }: HeldMails): string => `${nameOf(entry)}, since ${entry.since}: ${mails(listed)} without text`;

const writtenLine = ({ count, last }: WrittenTo): ReadonlyArray<string> =>
  count === 0 ? [] : [`You wrote ${mails(count)} to this address, the last one on ${last}. It can be a person.`];

const staying = ({ withText }: HeldMails): string => (withText === 0 ? 'The copy has no text of it.' : `The text of ${mails(withText)} is in the copy and stays.`);

const undoneLine = (owed: number): string => (owed === 0 ? '' : ` The next updates also get the text of ${mails(owed)}.`);

// The answer of `ask-marcel-office-sync leave-out`, in whole sentences: a person reads it, or a program that tells it to one.
export const renderLeaveOut = (done: LeaveOutDone): string => {
  if (done.kind === 'not-left-out') return 'That is not left out, so nothing was changed.';
  if (done.kind === 'undone') return `No longer left out: ${nameOf(done.entry)}. New mail of it gets its text again.${undoneLine(done.owed)}`;
  if (done.kind === 'list') return done.entries.length === 0 ? 'Nothing is left out.' : done.entries.map(({ entry, held }) => lineOf(entry, held)).join('\n');
  const start = done.isNew ? 'Left out' : `Left out since ${done.entry.since}`;
  const first = `${start}: ${nameOf(done.entry)}. ${staying(done.held)} New mail of it is listed without its text.`;
  return [first, ...writtenLine(done.writtenTo)].join('\n');
};
