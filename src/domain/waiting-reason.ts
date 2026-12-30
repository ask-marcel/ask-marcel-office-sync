import type { ReportEntry } from './report.ts';

// The three reasons of an item that failed at nothing: its time in this run was over, and the next run goes on with it by itself.
// Programs that read the problem file must tell them from a fault and from each other, so the row has fields for it (`Waits`).
export type WaitingWhat = 'conversations' | 'threads' | 'folders';

export type Waits =
  // Read in part. `subject` is null when only its id is known.
  | { readonly waits: 'conversation'; readonly subject: string | null; readonly read: number; readonly total: number }
  // Not come to: new mail can be in it.
  | { readonly waits: 'not-read'; readonly count: number; readonly what: WaitingWhat }
  | { readonly waits: 'file' };

// A conversation, a thread or a folder that the end of the time left without a look at it.
export const TIME_OVER = 'not read yet, because the time of its source in this run was over: the next run goes on';

// A file of a conversation that had its time. It starts with the kind of an error that passes.
export const FILE_WAITS_MESSAGE = 'the time of its conversation in this run was over, and the next run goes on with its files';
export const FILE_WAITS = `throttled: ${FILE_WAITS_MESSAGE}`;

// How a run names a conversation that it did not read to its end.
export const unfinishedReason = (read: number, total: number): string =>
  `${read} of ${total} messages are read, and its note is not written yet, because its time in this run was over: the next run goes on from there`;

export const unfinishedNote = (path: string, subject: string | undefined, { read, total }: { readonly read: number; readonly total: number }): ReportEntry => ({
  path,
  reason: unfinishedReason(read, total),
  waits: { waits: 'conversation', subject: subject === undefined || subject === '' ? null : subject, read, total },
});

// What the end of the time left without a look at it, as one entry.
export const waitingNotes = (count: number, what: WaitingWhat): ReadonlyArray<ReportEntry> =>
  count === 0 ? [] : [{ path: count === 1 ? `1 ${what.slice(0, -1)}` : `${count} ${what}`, reason: TIME_OVER, waits: { waits: 'not-read', count, what } }];

// A file has only its reason, which the state keeps for the next run.
export const waitsOf = ({ reason, waits }: ReportEntry): Waits | undefined => waits ?? (reason === FILE_WAITS ? { waits: 'file' } : undefined);
