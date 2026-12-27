import type { PruneLine, PrunedWords, Tally } from '../domain/prune-summary.ts';
import type { PruneUnit } from '../domain/prune-mail.ts';
import { relativeTo } from '../domain/index-page.ts';
import { ok } from '../domain/result.ts';
import type { FilesError } from './ports/files.ts';
import type { OwnWords } from './own-words.ts';
import type { PruneDisk } from './ports/prune-disk.ts';

export type PruneWordsDeps = { readonly disk: Pick<PruneDisk, 'sizeOf'>; readonly words?: OwnWords };

// `goes`: the units that a prune can delete now. `mine`: the files of them that it does not delete. `left`: a line for each file
// and unit that stays, and why.
export type SortedUnits = {
  readonly goes: ReadonlyArray<PruneUnit>;
  readonly mine: ReadonlySet<string>;
  readonly left: ReadonlyArray<PruneLine>;
  readonly words?: PrunedWords;
};

type Judged = { readonly unit: PruneUnit; readonly kind: 'goes' | 'stays' | 'unknown'; readonly mine: ReadonlyArray<string> };

const NOT_KNOWN = 'nobody knows whether somebody wrote in it';
const MOVES = 'somebody changed it, so it goes to _archive/kept/ and is not deleted';
const STAYS = 'somebody changed it';

const isArchived = (unit: PruneUnit): boolean => unit.row.sourceKind === 'archive';

// One file after the other: each is read whole.
const judgeUnit = async (words: OwnWords, unit: PruneUnit): Promise<Judged> => {
  const mine: string[] = [];
  for (const path of unit.files) {
    const standing = await words.judge(path);
    if (standing === 'unknown') return { unit, kind: 'unknown', mine: [] };
    if (standing === 'changed') mine.push(path);
  }
  return { unit, kind: mine.length > 0 && isArchived(unit) ? 'stays' : 'goes', mine };
};

const tallyOf = async (disk: Pick<PruneDisk, 'sizeOf'>, count: number, paths: ReadonlyArray<string>): Promise<Tally> => {
  const sizes = await Promise.all(paths.map(async (path) => (await disk.sizeOf(path)) ?? 0));
  return { count, bytes: sizes.reduce((total, size) => total + size, 0) };
};

type Refused = { readonly unit: PruneUnit; readonly error: FilesError };

type Moved = { readonly goes: ReadonlyArray<Judged>; readonly keptIn: ReadonlyArray<string>; readonly refused: ReadonlyArray<Refused> };

// The row of a unit whose note was kept says where it is.
const withPlace = (one: Judged, keptIn: ReadonlyArray<string>, kbRoot: string): Judged => {
  const place = keptIn[one.mine.findIndex((path) => relativeTo(kbRoot, path) === one.unit.note)];
  return place === undefined ? one : { ...one, unit: { ...one.unit, row: { ...one.unit.row, archivePath: relativeTo(kbRoot, place) } } };
};

// The changed files of each unit go out of the way before anything else of the prune is done, so a run that is killed at any
// moment after it has lost none of them: the next prune finds the rest of the unit as old as before. A unit whose file the disk
// does not let go stays whole.
const moveAway = async (words: OwnWords, judged: ReadonlyArray<Judged>): Promise<Moved> => {
  const goes: Judged[] = [];
  const places: string[] = [];
  const refused: Refused[] = [];
  for (const one of judged) {
    const kept = one.mine.length === 0 ? ok([]) : await words.keepAside(one.mine);
    if (kept.ok) {
      goes.push(withPlace(one, kept.value, words.kbRoot));
      places.push(...kept.value);
    } else refused.push({ unit: one.unit, error: kept.error });
  }
  return { goes, keptIn: places, refused };
};

const lineOf = (path: string, why: string): PruneLine => ({ action: 'keep', path, why });

// Looks at the files of the old units, and keeps what a person changed in them. A dry run only says it. With no way to ask, all
// of them go.
export const sortUnits = async ({ disk, words }: PruneWordsDeps, units: ReadonlyArray<PruneUnit>, dryRun: boolean): Promise<SortedUnits> => {
  if (words === undefined) return { goes: units, mine: new Set(), left: [] };
  const judged: Judged[] = [];
  for (const unit of units) judged.push(await judgeUnit(words, unit));
  const of = (kind: Judged['kind']): ReadonlyArray<PruneUnit> => judged.flatMap((one) => (one.kind === kind ? [one.unit] : []));
  const going = judged.filter(({ kind }) => kind === 'goes');
  const { goes, keptIn, refused } = dryRun ? { goes: going, keptIn: [], refused: [] } : await moveAway(words, going);
  const mine = goes.flatMap((one) => one.mine);
  const [stays, unknown] = [of('stays'), of('unknown')];
  const filesIn = (some: ReadonlyArray<PruneUnit>): ReadonlyArray<string> => some.flatMap(({ files }) => files);
  const left = [
    ...mine.map((path) => lineOf(relativeTo(words.kbRoot, path), MOVES)),
    ...stays.map(({ note }) => lineOf(note, STAYS)),
    ...unknown.map(({ note }) => lineOf(note, NOT_KNOWN)),
    ...refused.map(({ unit, error }) => lineOf(unit.note, `somebody changed it, and it could not be moved: ${error.message}`)),
  ];
  const told: PrunedWords = {
    moved: await tallyOf(disk, mine.length, dryRun ? mine : keptIn),
    keptIn,
    stays: await tallyOf(disk, stays.length, filesIn(stays)),
    unknown: await tallyOf(disk, unknown.length, filesIn(unknown)),
    refused: refused.length,
  };
  return { goes: goes.map(({ unit }) => unit), mine: new Set(mine), left, ...(left.length === 0 ? {} : { words: told }) };
};
