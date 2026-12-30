import type { ReportEntry } from '../domain/report.ts';
import type { SourceKind } from '../domain/sync-state.ts';

// The time that a source has in a run which must end by itself. What is not done then stays queued, and the next run goes on.
export type SourceTime = {
  readonly isOver: () => boolean;
  // Starts the time of one thread: no conversation takes the time of all the others. The first of a run has a little time also when
  // that of its source is over.
  readonly ofThread: (isFirst?: boolean) => () => boolean;
  // Starts a part of the time of the source, for work that comes before the threads are written.
  readonly partOf: (share: number) => () => boolean;
};

// What comes before the first thread is written has its parts, so the threads always have one too, however long the folders take.
export const SEARCH_PART = 0.2;
export const LISTING_PART = 0.4;
// With nothing in the queue, the folders can have more: else a long list is never read whole in one run.
export const LISTING_ALONE_PART = 0.8;
export const HEADERS_PART = 0.2;

export type RunTime = {
  // The time of a source that can end by itself between two threads. Undefined when the run has no limit.
  readonly of: (kind: SourceKind) => SourceTime | undefined;
  // How long this source may still go on before it is stopped. Undefined when the run has no limit.
  readonly leftFor: (kind: SourceKind) => number | undefined;
  // The sources used up the time of the run, so nothing more begins after them.
  readonly isSpent: () => boolean;
};

// Mail is read first. It ends by itself after half of the run, and is stopped a little later, so that the calendar, the chats and
// the files get their turn in each run, whatever a mailbox holds. The other sources share what is left.
const MAIL = { endsAt: 0.5, stopsAt: 0.6 } as const;
const OTHERS = { endsAt: 0.9, stopsAt: 1 } as const;
const ONE_THREAD = 0.3;
const FIRST_THREAD = 0.05;

export type RunLimit = {
  readonly limitMs: number | undefined;
  // The run asks for the mailbox and nothing else, so there is no source to leave time for.
  readonly isMailAlone?: boolean;
};

export const NO_TIME_LIMIT: RunTime = { of: () => undefined, leftFor: () => undefined, isSpent: () => false };

// `now` counts from the start of the program, so what ran before the first source is in the limit too.
export const createRunTime = (now: () => number, { limitMs, isMailAlone = false }: RunLimit): RunTime => {
  if (limitMs === undefined) return NO_TIME_LIMIT;
  const partOf = (kind: SourceKind): typeof MAIL | typeof OTHERS => (kind === 'mailbox' && !isMailAlone ? MAIL : OTHERS);
  return {
    of: (kind) => {
      const isOver = (): boolean => now() >= limitMs * partOf(kind).endsAt;
      return {
        isOver,
        ofThread: (isFirst = false) => {
          const [until, least] = [now() + limitMs * ONE_THREAD, now() + (isFirst ? limitMs * FIRST_THREAD : 0)];
          return () => now() >= least && (isOver() || now() >= until);
        },
        partOf: (share) => {
          const until = now() + limitMs * partOf(kind).endsAt * share;
          return () => isOver() || now() >= until;
        },
      };
    },
    leftFor: (kind) => limitMs * partOf(kind).stopsAt - now(),
    isSpent: () => now() >= limitMs * OTHERS.endsAt,
  };
};

// The rule that nothing waits for ever: a source that has a thread to write takes one up in each run, whatever came before it. Without
// it, a queue would only grow when the lists take all the time. Only the hard stop of the source ends that thread earlier.
export const oneAtLeast = (time: SourceTime): SourceTime => {
  let [isAsked, isBegun] = [false, false];
  return {
    ...time,
    isOver: () => {
      const isFirst = !isAsked;
      isAsked = true;
      return !isFirst && time.isOver();
    },
    ofThread: () => {
      const isFirst = !isBegun;
      isBegun = true;
      return time.ofThread(isFirst);
    },
  };
};

export const TIME_OVER = 'not read yet, because the time of its source in this run was over: the next run goes on';

// What the end of the time left without a look at it, as one entry.
export const waitingNotes = (count: number, what: 'conversations' | 'threads' | 'folders'): ReadonlyArray<ReportEntry> =>
  count === 0 ? [] : [{ path: count === 1 ? `1 ${what.slice(0, -1)}` : `${count} ${what}`, reason: TIME_OVER }];
