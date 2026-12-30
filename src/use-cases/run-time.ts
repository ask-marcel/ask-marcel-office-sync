import type { ReportEntry } from '../domain/report.ts';
import type { SourceKind } from '../domain/sync-state.ts';

// The time that a source has in a run which must end by itself. What is not done then stays queued, and the next run goes on.
export type SourceTime = {
  readonly isOver: () => boolean;
  // Starts the time of one thread: no conversation takes the time of all the others.
  readonly ofThread: () => () => boolean;
};

export type RunTime = {
  // The time of a source that can end by itself between two threads. Undefined when the run has no limit.
  readonly of: (kind: SourceKind) => SourceTime | undefined;
  // How long this source may still go on before it is stopped. Undefined when the run has no limit.
  readonly leftFor: (kind: SourceKind) => number | undefined;
};

// Mail is read first. It ends by itself after half of the run, and is stopped a little later, so that the calendar, the chats and
// the files get their turn in each run, whatever a mailbox holds. The other sources share what is left.
const MAIL = { endsAt: 0.5, stopsAt: 0.6 } as const;
const OTHERS = { endsAt: 0.9, stopsAt: 1 } as const;
const ONE_THREAD = 0.3;

export type RunLimit = {
  readonly limitMs: number | undefined;
  // The run asks for the mailbox and nothing else, so there is no source to leave time for.
  readonly isMailAlone?: boolean;
};

export const NO_TIME_LIMIT: RunTime = { of: () => undefined, leftFor: () => undefined };

// `now` counts from the start of the program, so what ran before the first source is in the limit too.
export const createRunTime = (now: () => number, { limitMs, isMailAlone = false }: RunLimit): RunTime => {
  if (limitMs === undefined) return NO_TIME_LIMIT;
  const partOf = (kind: SourceKind): typeof MAIL | typeof OTHERS => (kind === 'mailbox' && !isMailAlone ? MAIL : OTHERS);
  return {
    of: (kind) => {
      const isOver = (): boolean => now() >= limitMs * partOf(kind).endsAt;
      return {
        isOver,
        ofThread: () => {
          const until = now() + limitMs * ONE_THREAD;
          return () => isOver() || now() >= until;
        },
      };
    },
    leftFor: (kind) => limitMs * partOf(kind).stopsAt - now(),
  };
};

export const TIME_OVER = 'not read yet, because the time of its source in this run was over: the next run goes on';

// What the end of the time left without a look at it, as one entry.
export const waitingNotes = (count: number, what: 'conversations' | 'threads' | 'folders'): ReadonlyArray<ReportEntry> =>
  count === 0 ? [] : [{ path: count === 1 ? `1 ${what.slice(0, -1)}` : `${count} ${what}`, reason: TIME_OVER }];
