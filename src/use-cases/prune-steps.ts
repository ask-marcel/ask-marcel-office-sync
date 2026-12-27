import { dirname } from 'node:path/posix';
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
import { sortUnits } from './prune-words.ts';
import type { SortedUnits } from './prune-words.ts';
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
  readonly indexes: (pruned: ReadonlyArray<PruneUnit>) => Promise<void>;
};

export type { PruneLine, SourcePruned } from '../domain/prune-summary.ts';

// `words` says of each file whether a person changed it. Absent, a prune goes by age alone; the app always has it.
export type PruneStepsDeps = { readonly disk: PruneDisk; readonly owesDelete: WriteDown; readonly timezone: string; readonly words?: OwnWords };

export type PruneRules = { readonly limit: string; readonly keepList: ReadonlySet<string>; readonly dryRun: boolean; readonly recordChanges?: RecordChanges };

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
const summaryOf = (source: SourcePrune, judged: ReadonlyArray<JudgedUnit>, { goes, left, words }: SortedUnits, zone: string): Omit<SourcePruned, 'bytes' | 'stuck'> => {
  const gone = new Set(goes.map(({ note }) => note));
  const isLeft = ({ unit, verdict }: JudgedUnit): boolean => verdict.kind === 'prune' && !gone.has(unit.note);
  const lines = judged.filter((one) => !isLeft(one)).flatMap(({ unit, verdict }) => lineOf(unit, verdict, zone) ?? []);
  return {
    source: source.name,
    pruned: goes.length,
    kept: judged.filter(({ verdict }) => verdict.kind === 'keep').length,
    lines: [...lines, ...left],
    ...(words === undefined ? {} : { words }),
  };
};

// What a prune deletes of one source now, and the summary of it.
type Planned = { readonly sorted: SortedUnits; readonly files: ReadonlyArray<string>; readonly summary: Omit<SourcePruned, 'stuck'> };

const planOf = async (deps: PruneStepsDeps, rules: PruneRules, source: SourcePrune): Promise<Planned> => {
  const judged = source.units.map((unit) => ({ unit, verdict: judge(unit.facts, rules.limit, rules.keepList) }));
  const old = judged.filter(({ verdict }) => verdict.kind === 'prune').map(({ unit }) => unit);
  const sorted = await sortUnits(deps, old, rules.dryRun);
  const ofUnits = sorted.goes.flatMap((unit) => unit.files).filter((path) => !sorted.mine.has(path));
  const files = [...source.owed.filter((path) => source.holds?.(path) !== true), ...ofUnits, ...(source.extra?.(sorted.goes) ?? [])];
  return { sorted, files, summary: { ...summaryOf(source, judged, sorted, deps.timezone), bytes: await sizeOfAll(deps.disk, files) } };
};

// For each source, in this order: the files that a person changed go out of the way, then the rows, the state without the units and with their files owed,
// the index lines, the deletes, then the state with nothing owed. A run killed before the first save
// deleted nothing and gives the rows again; one killed after it leaves the files owed in the state,
// and the next prune deletes them first. A path that a unit holds again is never deleted.
export const pruneSource = async (deps: PruneStepsDeps, rules: PruneRules, source: SourcePrune): Promise<Result<SourcePruned, StepError>> => {
  const { sorted, files, summary } = await planOf(deps, rules, source);
  const { goes: pruned, mine } = sorted;
  if (rules.dryRun) deps.words?.wouldGo(files);
  const isNothing = files.length + mine.size + source.owed.length === 0;
  if (rules.dryRun || isNothing) return ok({ ...summary, stuck: 0 });
  const recorded = await recordRows(
    rules.recordChanges,
    pruned.map((unit) => unit.row)
  );
  if (!recorded.ok) return recorded;
  // The moved files too, although nothing is there to delete: then the next prune ends what a killed one left, the index lines too.
  const committed = await source.commit(pruned, [...files, ...mine]);
  if (!committed.ok) return committed;
  await source.indexes(pruned);
  const stuck = await deleteAll(deps, source.root, files);
  const settled = await source.commit([], []);
  return settled.ok ? ok({ ...summary, stuck }) : settled;
};
