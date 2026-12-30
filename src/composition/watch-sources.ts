import type { Result } from '../domain/result.ts';
import { err } from '../domain/result.ts';
import type { SourceKind } from '../domain/sync-state.ts';
import type { SourceWaits } from '../infra/source-waits.ts';
import type { PacedStates } from '../use-cases/paced-states.ts';
import { peekAt } from '../use-cases/peek-at.ts';
import type { Files } from '../use-cases/ports/files.ts';
import type { StepError } from '../use-cases/ports/step-error.ts';
import { NO_TIME_LIMIT } from '../use-cases/run-time.ts';
import type { RunTime } from '../use-cases/run-time.ts';
import type { Config } from './config.ts';

type Sync<I, R> = (input: I) => Promise<Result<R, StepError>>;

const MINUTE_MS = 60_000;

// How long a source goes on with no good answer. A person can take many minutes to sign in, and no call answers
// while the browser waits for them; and one download may take longer when the environment gives it more time.
export const silenceFor = ({ interactive, downloadTimeoutMs }: Pick<Config, 'interactive' | 'downloadTimeoutMs'>): number =>
  Math.max((interactive ? 20 : 10) * MINUTE_MS, (downloadTimeoutMs ?? 0) + MINUTE_MS);

// The files as a source uses them: once it has stopped, each change it would still make never begins. A read
// shows that it works.
export const whileRunning = (files: Files, { here, onDisk }: Pick<SourceWaits, 'here' | 'onDisk'>): Files => ({
  readText: async (path) => here(async () => files.readText(path)),
  peekText: async (path) => here(async () => peekAt(files, path)),
  carry: (to, from) => files.carry?.(to, from),
  wentAside: async (from, to) => files.wentAside?.(from, to),
  readBytes: async (path) => here(async () => files.readBytes(path)),
  listDirectoryNames: async (path) => here(async () => files.listDirectoryNames(path)),
  exists: async (path) => here(async () => files.exists(path)),
  writeText: async (path, content) => onDisk(async () => files.writeText(path, content)),
  writeBytes: async (path, bytes) => onDisk(async () => files.writeBytes(path, bytes)),
  move: async (from, to) => onDisk(async () => files.move(from, to)),
});

export type WatchSourcesDeps = {
  readonly waits: Pick<SourceWaits, 'source'>;
  readonly states: Pick<PacedStates, 'during'>;
  readonly started: (kind: SourceKind) => void;
  // The time of the run, and where the work is. Absent, the run has no limit.
  readonly time?: Pick<RunTime, 'leftFor'>;
  readonly place?: () => string;
  // Saves what the source leaves for the next run, also when it had to stop.
  // `isWhole`: it came to its end, and the disk took its last save.
  readonly ended?: (isWhole: boolean) => Promise<void>;
  // The bar of a source that stopped goes, since the source itself does nothing more.
  readonly stopped: () => void;
};

const NOT_BEGUN = 'the time of this run was over before this source began. The next run goes on';

const GOES_ON = 'so this source stopped here. What is saved stays, and the next run goes on from there';
// Only mail keeps its place in the list of what it holds, and a source that still reads its list has no place on the counter.
const STARTS_AGAIN = 'so this source stopped here. What is saved stays. A list that was not read to its end starts again in the next run';
const MORE_TIME = 'If it stops here again, run the update in a terminal or give it a longer --time-limit (0 is no limit)';

const stoppedAt = (why: string, place: string, next = GOES_ON): string => [why, ...(place === '' ? [] : [`at ${place}`]), next].join(', ');

const outOfTimeAt = (place: string, isListing: boolean): string => `${stoppedAt('its time in this run was over', place, isListing ? STARTS_AGAIN : GOES_ON)}. ${MORE_TIME}`;

const isOver = (leftMs: number | undefined): boolean => leftMs !== undefined && leftMs <= 0;

const tooLate = (message: string): Result<never, StepError> => err({ step: 'time', cause: 'throttled', message });

// What a source is that had to stop: where its work was is asked before its bar goes.
const stoppedFor = ({ time = NO_TIME_LIMIT, place = () => '', stopped }: WatchSourcesDeps, kind: SourceKind): Result<never, StepError> => {
  const at = place();
  stopped();
  return isOver(time.leftFor(kind))
    ? tooLate(outOfTimeAt(at, at === '' && kind !== 'mailbox'))
    : err({ step: 'waits', cause: 'throttled', message: stoppedAt('Microsoft was busy or did not answer for too long', at) });
};

// The same sync, said when it starts, with a limit for its waits and with its saves paced. One that had
// to stop is a source that failed: the run names it and goes on with the next one.
export const createWatchSources =
  (deps: WatchSourcesDeps) =>
  <I, R>(kind: SourceKind, sync: Sync<I, R>): Sync<I, R> =>
  async (input) => {
    const { leftFor } = deps.time ?? NO_TIME_LIMIT;
    const leftMs = leftFor(kind);
    if (isOver(leftMs)) return tooLate(NOT_BEGUN);
    deps.started(kind);
    const work = async (): ReturnType<typeof sync> => sync(input);
    const { done, saved } = await deps.states.during(async () => deps.waits.source(kind, work, leftMs));
    await deps.ended?.(saved.ok && done?.ok === true);
    if (done === undefined) return stoppedFor(deps, kind);
    return done.ok && !saved.ok ? err({ step: 'saveState', cause: saved.error.kind, message: saved.error.message }) : done;
  };
