import { DEFAULT_KEEP_RUNS_DAYS } from '../domain/change-row.ts';
import { LAST_UPDATE_FILE, heldKeptNotes, lacksProblems, parseLastUpdate, serializeLastUpdate } from '../domain/last-update.ts';
import type { LastUpdate } from '../domain/last-update.ts';
import { refusedOf, sumOfWords } from '../domain/prune-summary.ts';
import { changedNotesOf } from '../domain/mended-notes.ts';
import { isPartial } from '../domain/update-scope.ts';
import type { Clock } from './ports/clock.ts';
import type { Files } from './ports/files.ts';
import type { Logger } from './ports/logger.ts';
import type { PickerView } from './ports/picker-view.ts';
import type { Prompt } from './ports/prompt.ts';
import type { RunSync, RunSyncInput } from './run-sync.ts';
import type { SourceRun } from './sync-site.ts';
import type { RecordChanges } from './ports/record-changes.ts';
import type { OpenChangeLog } from './change-log.ts';
import type { OpenProblemLog } from './problem-log.ts';
import { owesProblemFile } from './problem-file.ts';
import type { WriteProblemFile, WriteProblemFileInput } from './problem-file.ts';
import type { Prune } from './prune.ts';
import type { PruneView } from './ports/prune-view.ts';
import { pruneAfter } from './run-prune.ts';
import type { PruneOutcome, PruneRequest } from './run-prune.ts';
import type { Result } from '../domain/result.ts';
import type { RunFailure } from './run-sync.ts';
import { leftCopiesLine } from './repairs.ts';
import type { CopiesByCause } from './unnamed-copies.ts';

export type UpdateInput = RunSyncInput & {
  readonly maxAgeMinutes?: number;
  // How many days of `_runs/` folders to keep. Absent, the default.
  readonly keepRunsDays?: number;
  // The prune after the sync, when a number is given or kept. Absent, nothing is pruned.
  readonly prune?: PruneRequest;
};

export type UpdateWhenStale = (input: UpdateInput) => ReturnType<RunSync>;

export type UpdateWhenStaleDeps = {
  readonly runSync: RunSync;
  readonly files: Files;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly prompt: Prompt;
  readonly view: Pick<PickerView, 'stillFresh' | 'changeFile' | 'problemFile'>;
  readonly kbRoot: string;
  // The copies that a run before this one made and did not name, for example since a source had to stop.
  readonly leftCopies?: () => Promise<CopiesByCause>;
  // The record of this run is on the disk, so what it names is told.
  readonly recorded?: () => Promise<void>;
  // The screen and the record say where each changed file went that a prune did not delete.
  readonly named?: () => Promise<void>;
  // The file naming each item the run changed, under the start time of the run, written as it goes.
  readonly openChangeLog: OpenChangeLog;
  // The file naming each item the run could not get, in the same folder: written as the sources go, so
  // no item is saved as done before its row is on disk, and ended with the run. Without the log it is
  // written at the end only.
  readonly openProblemLog?: OpenProblemLog;
  readonly writeProblems: WriteProblemFile;
  // The prune after a sync that got to the end, and its words. Absent, a sync never prunes.
  readonly prune?: Prune;
  readonly pruneView?: PruneView;
};

const MINUTE = 60_000;

const recordPath = (deps: UpdateWhenStaleDeps): string => `${deps.kbRoot}/${LAST_UPDATE_FILE}`;

// What the record holds of the last full update, or nothing when there is no record.
const heldRecord = async (deps: UpdateWhenStaleDeps): Promise<LastUpdate> => {
  const text = await deps.files.readText(recordPath(deps));
  return text.ok ? { at: parseLastUpdate(text.value), unwritten: lacksProblems(text.value), kept: heldKeptNotes(text.value) } : {};
};

// A run that got to the end: `unwritten` says that its problem file is not whole.
// `kept`: where the prune after it moved what somebody had changed.
type Ended = { readonly at: string; readonly ran: ReadonlyArray<SourceRun>; readonly unwritten: boolean; readonly kept: ReadonlyArray<string>; readonly left?: CopiesByCause };

// Whole minutes since the last update started, or no end of them when there is no record or its time
// is ahead of the clock: a clock set back must not turn every update after it off.
const minutesSinceLast = async (deps: UpdateWhenStaleDeps, now: string): Promise<number> => {
  const { at } = await heldRecord(deps);
  const elapsed = at === undefined ? -1 : Date.parse(now) - Date.parse(at);
  return elapsed < 0 ? Number.POSITIVE_INFINITY : Math.floor(elapsed / MINUTE);
};

// How long ago the last update started, when that is less than the max age. None without a max age.
const freshness = async (deps: UpdateWhenStaleDeps, now: string, maxAge: number | undefined): Promise<{ readonly ago: number; readonly maxAge: number } | undefined> => {
  if (maxAge === undefined) return undefined;
  const ago = await minutesSinceLast(deps, now);
  return ago < maxAge ? { ago, maxAge } : undefined;
};

// An update that left a kind of source out is not a full one: counted as full, it would make the next
// update with a max age skip the kinds nobody read.
const isFullUpdate = (input: UpdateInput): boolean => input.command === 'update' && !isPartial(input.scope ?? {});

// The record after a run that finished: a full update is the last full update and the last run. A
// named run, a sync from the picker or an update of some kinds is the last run only, and keeps the
// time of the last full update.
// The mark of a problem file that is not whole belongs to the last full update, as its time does.
const recordAfter = async (deps: UpdateWhenStaleDeps, input: UpdateInput, { at, ran, unwritten, kept, left }: Ended): Promise<string> => {
  const stopped = left === undefined ? [] : [...left.changed, ...left.again].filter((copy) => copy.endsWith('.md'));
  const changed = changedNotesOf(deps.kbRoot, [...new Set([...ran.flatMap(({ changedNotes = [] }) => changedNotes), ...stopped])]);
  const held = await heldRecord(deps);
  const notes = { changed, kept: changedNotesOf(deps.kbRoot, kept) ?? held.kept };
  if (isFullUpdate(input)) return serializeLastUpdate(at, at, unwritten, notes);
  return serializeLastUpdate(held.at, at, held.unwritten, notes);
};

// Kept for every run that finished, failed items included: a source that fails on every run would
// otherwise turn the skip off for good. A run that stopped, a dry run and a sync that ran no source
// keep nothing.
const keep = async (deps: UpdateWhenStaleDeps, input: UpdateInput, ended: Ended): Promise<boolean> => {
  if (input.dryRun || (!isFullUpdate(input) && ended.ran.length === 0)) return false;
  const written = await deps.files.writeText(recordPath(deps), await recordAfter(deps, input, ended));
  if (written.ok) await deps.recorded?.();
  else deps.logger.warn('lastUpdate.unkept', { cause: written.error.kind });
  return written.ok;
};

// After a prune that got to its end, where each changed file went is said on the screen and in the record.
const keepAndName = async (deps: UpdateWhenStaleDeps, input: UpdateInput, cleaned: PruneOutcome | undefined, ended: Ended): Promise<void> => {
  const left = input.dryRun ? undefined : await deps.leftCopies?.();
  const isKept = await keep(deps, input, { ...ended, left });
  // Without the record the next run names them, so they are named one time.
  const line = isKept && left ? leftCopiesLine(deps.kbRoot, left) : undefined;
  if (line !== undefined) deps.prompt.show(line);
  if (isKept && cleaned?.ok === true) await deps.named?.();
};

type Synced = { readonly synced: Awaited<ReturnType<RunSync>>; readonly left: WriteProblemFileInput };

// The sync with its two files open, and what its problem file has to hold. A run that stopped names the
// problems of the sources that ran before it stopped, and those the last one recorded as it went.
const syncedWith = async (deps: UpdateWhenStaleDeps, input: UpdateInput, startedAt: string, recordChanges: RecordChanges): Promise<Synced> => {
  const { dryRun } = input;
  const log = deps.openProblemLog?.({ startedAt, dryRun });
  const synced = await deps.runSync({ ...input, recordChanges, recordProblems: log?.record });
  return { synced, left: { startedAt, dryRun, ran: synced.ok ? synced.value : (synced.error.ran ?? []), recorded: log?.lines() } };
};

// An agent can ask for an update before each question it answers: with a max age, an update that
// follows one a short time ago does nothing, asks Graph nothing, and leaves the last report in place.
// Each source records its rows in the change file before it saves its state, so a run that stopped,
// or was killed, leaves on disk the rows of what it wrote. Only a run that got to the end moves
// `last_run`.
export const createUpdateWhenStale =
  (deps: UpdateWhenStaleDeps): UpdateWhenStale =>
  async (input) => {
    const now = deps.clock.nowIso();
    const fresh = await freshness(deps, now, input.maxAgeMinutes);
    if (fresh !== undefined) {
      deps.prompt.show(deps.view.stillFresh(fresh.ago, fresh.maxAge));
      return { ok: true, value: [] };
    }
    const log = deps.openChangeLog({ startedAt: now, dryRun: input.dryRun });
    const { synced, left } = await syncedWith(deps, input, now, log.record);
    const cleaned = synced.ok ? await pruned(deps, input, log.record) : undefined;
    const outcome = synced.ok ? withPrune(synced.value, cleaned) : synced;
    const changes = await log.close(input.keepRunsDays ?? DEFAULT_KEEP_RUNS_DAYS);
    const problems = await deps.writeProblems(left);
    if (synced.ok) await keepAndName(deps, input, cleaned, { at: now, ran: synced.value, kept: keptBy(cleaned), unwritten: problems === undefined && owesProblemFile(left) });
    if (changes !== undefined) deps.prompt.show(deps.view.changeFile(changes));
    if (problems !== undefined) deps.prompt.show(deps.view.problemFile(problems));
    return withProblems(outcome, left, problems);
  };

// A prune runs after a sync that got to the end, failed items included, never before and never after a
// sync that stopped. Its rows go in the change file of the sync, after the rows of the sync.
const pruned = async (deps: UpdateWhenStaleDeps, input: UpdateInput, record: RecordChanges): Promise<PruneOutcome | undefined> =>
  input.prune === undefined || deps.prune === undefined || deps.pruneView === undefined
    ? undefined
    : pruneAfter({ prompt: deps.prompt, view: deps.pruneView, prune: deps.prune }, input.prune, record);

const keptBy = (outcome: PruneOutcome | undefined): ReadonlyArray<string> => (outcome?.ok === true ? sumOfWords(outcome.value).keptIn : []);

// A prune that stopped stops the run; files it could not delete count as failed, for the exit code.
const withPrune = (ran: ReadonlyArray<SourceRun>, outcome: PruneOutcome | undefined): Result<ReadonlyArray<SourceRun>, RunFailure> => {
  if (outcome === undefined) return { ok: true, value: ran };
  if (!outcome.ok) return { ok: false, error: { ...outcome.error, ran } };
  const stuck = outcome.value.reduce((total, source) => total + refusedOf(source), 0);
  const synced = { ok: true, value: ran } as const;
  return stuck === 0 ? synced : withFailure(synced, failedLine('prune', stuck));
};

// A line that is no source, so what went wrong after the sources counts as failed, for the exit code.
const failedLine = (kind: 'prune' | 'problems' | 'pages', failed: number): SourceRun => ({
  id: kind,
  kind,
  source: kind,
  summary: { converted: 0, moved: 0, archived: 0, skipped: 0, failed, queued: 0 },
  notes: { skipped: [], failed: [], givenUp: [], archived: [] },
});

// Some problems are named one time only, as a file you cannot open is: a run that could not write them
// down must not look like a clean one.
const PROBLEMS_UNWRITTEN = failedLine('problems', 1);

const withFailure = (outcome: Result<ReadonlyArray<SourceRun>, RunFailure>, line: SourceRun): Result<ReadonlyArray<SourceRun>, RunFailure> =>
  outcome.ok ? { ok: true, value: [...outcome.value, line] } : outcome;

// The pages that are drawn after the sources and could not be written.
export const withUnwrittenPages = (outcome: Result<ReadonlyArray<SourceRun>, RunFailure>, pages: number): Result<ReadonlyArray<SourceRun>, RunFailure> =>
  pages === 0 ? outcome : withFailure(outcome, failedLine('pages', pages));

const withProblems = (
  outcome: Result<ReadonlyArray<SourceRun>, RunFailure>,
  left: WriteProblemFileInput,
  written: string | undefined
): Result<ReadonlyArray<SourceRun>, RunFailure> => (written === undefined && owesProblemFile(left) ? withFailure(outcome, PROBLEMS_UNWRITTEN) : outcome);
