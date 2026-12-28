import { dirname } from 'node:path/posix';
import { sumOfWords } from '../domain/prune-summary.ts';
import type { PruneLine, SourcePruned } from '../domain/prune-summary.ts';
import type { PruneUnit } from '../domain/prune-mail.ts';
import { judge } from '../domain/prune-rule.ts';
import type { Verdict } from '../domain/prune-rule.ts';
import type { Result } from '../domain/result.ts';
import { ok } from '../domain/result.ts';
import { dayIn } from '../domain/zoned-day.ts';
import type { PruneDisk } from './ports/prune-disk.ts';
import type { RecordChanges } from './ports/record-changes.ts';
import type { StepError } from './ports/step-error.ts';
import type { OwnWords } from './own-words.ts';
import { sortFiles, sortUnits } from './prune-words.ts';
import type { SortedFiles, SortedUnits } from './prune-words.ts';
import type { WriteDown } from './put-aside.ts';
import { recordRows } from './record-rows.ts';

// One source as a prune sees it. `commit` saves its state without the units given, with the mark of
// this prune and the files owed; `owed` is what an earlier prune owed and did not delete; `holds` says
// whether a unit of the state holds a path now, absent for a folder that keeps no state; `extra` names
// the shared files the pruned units leave with no user, absent when the source shares none; `indexes` takes the lines of the pruned units out of the pages that list them.
export type SourcePrune = {
  readonly name: string;
  readonly root: string;
  readonly units: ReadonlyArray<PruneUnit>;
  readonly owed: ReadonlyArray<string>;
  readonly holds?: (path: string) => boolean;
  readonly extra?: (pruned: ReadonlyArray<PruneUnit>) => ReadonlyArray<string>;
  readonly commit: (pruned: ReadonlyArray<PruneUnit>, owed: ReadonlyArray<string>) => Promise<Result<void, StepError>>;
  // Draws the pages that list these files without them: what this prune takes away, and what a prune that was killed still owes.
  readonly indexes: (gone: ReadonlyArray<string>) => Promise<void>;
};

export type { PruneLine, SourcePruned } from '../domain/prune-summary.ts';

// `words` says of each file whether a person changed it. Absent, a prune goes by age alone; the app always has it.
export type PruneStepsDeps = { readonly disk: PruneDisk; readonly owesDelete: WriteDown; readonly timezone: string; readonly words?: OwnWords };

export type PruneRules = {
  readonly limit: string;
  readonly keepList: ReadonlySet<string>;
  readonly dryRun: boolean;
  readonly deleteUnknown?: boolean;
  readonly recordChanges?: RecordChanges;
};

const dayOf = (moment: string, zone: string): string => (moment.length === 10 ? moment : dayIn(moment, zone));

const lineOf = (unit: PruneUnit, verdict: Verdict, zone: string): PruneLine | undefined => {
  if (verdict.kind === 'keep') return { action: 'keep', path: unit.note, why: verdict.reason };
  if (verdict.kind === 'young') return undefined;
  return { action: 'prune', path: unit.note, why: `${unit.ageLabel} ${dayOf(verdict.age, zone)}` };
};

const sizeOfAll = async (disk: PruneDisk, paths: ReadonlyArray<string>): Promise<number> => {
  const sizes = await Promise.all(paths.map(async (path) => (await disk.sizeOf(path)) ?? 0));
  return sizes.reduce((total, size) => total + size, 0);
};

// Each file goes, then each folder that its delete left empty, up to the folder of the source. A file
// that will not delete is written down, and the next run tries again.
export const deleteAll = async (deps: PruneStepsDeps, root: string, paths: ReadonlyArray<string>): Promise<number> => {
  const done = await Promise.all(paths.map(async (path) => ({ path, removed: await deps.disk.remove(path) })));
  const stuck = done.flatMap((one) => (one.removed.ok ? [] : [{ path: one.path, error: one.removed.error }]));
  for (const folder of new Set(paths.map((path) => dirname(path)))) await deps.disk.removeEmpty(folder, root);
  await deps.owesDelete(stuck);
  return stuck.length;
};

type JudgedUnit = { readonly unit: PruneUnit; readonly verdict: Verdict };

// The lines come in the order of the units, then what stays for the words of a person.
const summaryOf = (
  source: SourcePrune,
  judged: ReadonlyArray<JudgedUnit>,
  { goes, left, unsure, words }: SortedUnits,
  loose: SortedFiles,
  zone: string
): Omit<SourcePruned, 'bytes' | 'stuck'> => {
  const gone = new Set(goes.map(({ note }) => note));
  const isLeft = ({ unit, verdict }: JudgedUnit): boolean => verdict.kind === 'prune' && !gone.has(unit.note);
  const withDoubt = (line: PruneLine): PruneLine =>
    line.action === 'prune' && unsure.has(line.path) ? { ...line, why: `${line.why}; nobody knows whether somebody wrote in it` } : line;
  const lines = judged.filter((one) => !isLeft(one)).flatMap(({ unit, verdict }) => lineOf(unit, verdict, zone) ?? []);
  const told = [words, loose.words].flatMap((some) => (some === undefined ? [] : [{ words: some }]));
  return {
    source: source.name,
    pruned: goes.length,
    kept: judged.filter(({ verdict }) => verdict.kind === 'keep').length,
    lines: [...lines.map(withDoubt), ...left, ...loose.left],
    ...(told.length === 0 ? {} : { words: sumOfWords(told) }),
  };
};

// What a prune deletes of one source now, and the summary of it.
type Planned = {
  readonly pruned: ReadonlyArray<PruneUnit>;
  readonly mine: ReadonlyArray<string>;
  readonly waits: ReadonlyArray<string>;
  readonly files: ReadonlyArray<string>;
  readonly summary: Omit<SourcePruned, 'stuck'>;
};

const planOf = async (deps: PruneStepsDeps, rules: PruneRules, source: SourcePrune): Promise<Planned> => {
  const judged = source.units.map((unit) => ({ unit, verdict: judge(unit.facts, rules.limit, rules.keepList) }));
  const old = judged.filter(({ verdict }) => verdict.kind === 'prune').map(({ unit }) => unit);
  const sorted = await sortUnits(deps, old, rules);
  const ofUnits = sorted.goes.flatMap((unit) => unit.files).filter((path) => !sorted.mine.has(path));
  const owed = source.owed.filter((path) => source.holds?.(path) !== true);
  const loose = await sortFiles(deps, [...new Set([...owed, ...(source.extra?.(sorted.goes) ?? [])])], rules);
  const files = [...loose.goes, ...ofUnits];
  const summary = summaryOf(source, judged, sorted, loose, deps.timezone);
  return { pruned: sorted.goes, mine: [...sorted.mine, ...loose.mine], waits: loose.waits, files, summary: { ...summary, bytes: await sizeOfAll(deps.disk, files) } };
};

// For each source, in this order: the files that a person changed go out of the way, then the rows, the state without the units and with their files owed,
// the index lines, the deletes, then the state that owes only what waits. A run killed before the first save
// deleted nothing and gives the rows again; one killed after it leaves the files owed in the state,
// and the next prune deletes them first. A path that a unit holds again is never deleted.
export const pruneSource = async (deps: PruneStepsDeps, rules: PruneRules, source: SourcePrune): Promise<Result<SourcePruned, StepError>> => {
  const { pruned, mine, waits, files, summary } = await planOf(deps, rules, source);
  if (rules.dryRun) deps.words?.wouldGo(files);
  // Files that wait and are owed already need no new state.
  const isNothing = files.length + mine.length === 0 && waits.length === source.owed.length;
  if (rules.dryRun || isNothing) return ok({ ...summary, stuck: 0 });
  const recorded = await recordRows(
    rules.recordChanges,
    pruned.map((unit) => unit.row)
  );
  if (!recorded.ok) return recorded;
  // The moved files too, although nothing is there to delete: then the next prune ends what a killed one left, the index lines too.
  const committed = await source.commit(pruned, [...files, ...mine, ...waits]);
  if (!committed.ok) return committed;
  await source.indexes([...new Set([...pruned.flatMap((unit) => unit.files), ...files, ...mine])]);
  const stuck = await deleteAll(deps, source.root, files);
  const settled = await source.commit([], waits);
  return settled.ok ? ok({ ...summary, stuck }) : settled;
};
