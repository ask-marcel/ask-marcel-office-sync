import { NO_WORDS } from '../domain/prune-summary.ts';
import type { PruneLine, PrunedWords, SourcePruned, Tally } from '../domain/prune-summary.ts';
import type { PruneUnit } from '../domain/prune-mail.ts';
import { relativeTo } from '../domain/index-page.ts';
import { isLeftover } from '../domain/leftover-file.ts';
import { ok } from '../domain/result.ts';
import type { FilesError } from './ports/files.ts';
import type { OwnWords } from './own-words.ts';
import type { PruneDisk } from './ports/prune-disk.ts';

export type PruneWordsDeps = { readonly disk: Pick<PruneDisk, 'sizeOf'>; readonly words?: OwnWords };

// `deleteUnknown`: the person asked this one time to delete the files too of which nobody knows. A changed one never goes.
export type SortRules = { readonly dryRun: boolean; readonly deleteUnknown?: boolean };

// `goes`: the units that a prune can delete now. `mine`: the files of them that it does not delete. `left`: a line for each file
// and unit that stays, and why. `unsure`: the notes of the units that go although nobody knows.
export type SortedUnits = {
  readonly goes: ReadonlyArray<PruneUnit>;
  readonly mine: ReadonlySet<string>;
  readonly left: ReadonlyArray<PruneLine>;
  readonly unsure: ReadonlySet<string>;
  readonly words?: PrunedWords;
};

type Judged = { readonly unit: PruneUnit; readonly kind: 'goes' | 'stays' | 'unknown' | 'unread'; readonly mine: ReadonlyArray<string>; readonly isUnsure: boolean };

const NOT_KNOWN = 'nobody knows whether somebody wrote in it';
const NOT_READ = 'the record of its texts is damaged or cannot be read, so nobody knows whether somebody wrote in it';
const MOVED_BEFORE = 'somebody changed it, and an earlier run moved it to';
const MOVES = 'somebody changed it, so it goes to _archive/kept/ and is not deleted';
const STAYS = 'somebody changed it';
const notMoved = (error: FilesError): string => `somebody changed it, and it could not be moved: ${error.message}`;

const isArchived = (unit: PruneUnit): boolean => unit.row.sourceKind === 'archive';

// One file after the other: each is read whole.
const judgeUnit = async (words: OwnWords, unit: PruneUnit, deleteUnknown: boolean): Promise<Judged> => {
  const mine: string[] = [];
  let isUnsure = false;
  for (const path of unit.files) {
    const standing = await words.judge(path);
    if (standing === 'unread') return { unit, kind: 'unread', mine: [], isUnsure: false };
    if (standing === 'unknown') {
      if (!deleteUnknown || !(await words.letGo(path))) return { unit, kind: 'unknown', mine: [], isUnsure: false };
      isUnsure = true;
    }
    if (standing === 'changed') mine.push(path);
  }
  return { unit, kind: mine.length > 0 && isArchived(unit) ? 'stays' : 'goes', mine, isUnsure };
};

const tallyOf = async (disk: Pick<PruneDisk, 'sizeOf'>, count: number, paths: ReadonlyArray<string>): Promise<Tally> => {
  const sizes = await Promise.all(paths.map(async (path) => (await disk.sizeOf(path)) ?? 0));
  return { count, bytes: sizes.reduce((total, size) => total + size, 0) };
};

type Refused = { readonly unit: PruneUnit; readonly error: FilesError };

type Moved = { readonly goes: ReadonlyArray<Judged>; readonly keptIn: ReadonlyArray<string>; readonly refused: ReadonlyArray<Refused> };

// The row of a unit whose note was kept says where it is. `before`: where a run put it that was stopped before it wrote the row.
const withPlace = (one: Judged, keptIn: ReadonlyArray<string>, kbRoot: string, before: string | undefined): Judged => {
  const now = keptIn[one.mine.findIndex((path) => relativeTo(kbRoot, path) === one.unit.note)];
  const place = now === undefined ? before : relativeTo(kbRoot, now);
  return place === undefined ? one : { ...one, unit: { ...one.unit, row: { ...one.unit.row, archivePath: place } } };
};

// The changed files of each unit go out of the way before anything else of the prune is done, so a run that is killed at any
// moment after it has lost none of them: the next prune finds the rest of the unit as old as before. A unit whose file the disk
// does not let go stays whole.
const moveAway = async (words: OwnWords, judged: ReadonlyArray<Judged>): Promise<Moved> => {
  const before = new Map((await words.unnamed()).map(({ from, to }) => [from, to]));
  const goes: Judged[] = [];
  const places: string[] = [];
  const refused: Refused[] = [];
  for (const one of judged) {
    const kept = one.mine.length === 0 ? ok([]) : await words.keepAside(one.mine);
    if (kept.ok) {
      goes.push(withPlace(one, kept.value, words.kbRoot, before.get(one.unit.note)));
      places.push(...kept.value);
    } else refused.push({ unit: one.unit, error: kept.error });
  }
  return { goes, keptIn: places, refused };
};

const lineOf = (path: string, why: string): PruneLine => ({ action: 'keep', path, why });

// Looks at the files of the old units, and keeps what a person changed in them. A dry run only says it. With no way to ask, all
// of them go.
export const sortUnits = async ({ disk, words }: PruneWordsDeps, units: ReadonlyArray<PruneUnit>, { dryRun, deleteUnknown = false }: SortRules): Promise<SortedUnits> => {
  if (words === undefined) return { goes: units, mine: new Set(), left: [], unsure: new Set() };
  const judged: Judged[] = [];
  for (const unit of units) judged.push(await judgeUnit(words, unit, deleteUnknown));
  const of = (kind: Judged['kind']): ReadonlyArray<PruneUnit> => judged.flatMap((one) => (one.kind === kind ? [one.unit] : []));
  const going = judged.filter(({ kind }) => kind === 'goes');
  const { goes, keptIn, refused } = dryRun ? { goes: going, keptIn: [], refused: [] } : await moveAway(words, going);
  const mine = goes.flatMap((one) => one.mine);
  const [stays, unknown, unread] = [of('stays'), of('unknown'), of('unread')];
  const unsure = goes.flatMap((one) => (one.isUnsure ? [one.unit] : []));
  const filesIn = (some: ReadonlyArray<PruneUnit>): ReadonlyArray<string> => some.flatMap(({ files }) => files);
  const left = [
    ...mine.map((path) => lineOf(relativeTo(words.kbRoot, path), MOVES)),
    ...stays.map(({ note }) => lineOf(note, STAYS)),
    ...unknown.map(({ note }) => lineOf(note, NOT_KNOWN)),
    ...unread.map(({ note }) => lineOf(note, NOT_READ)),
    ...refused.map(({ unit, error }) => lineOf(unit.note, notMoved(error))),
  ];
  const told: PrunedWords = {
    ...NO_WORDS,
    unread: await tallyOf(disk, unread.length, filesIn(unread)),
    moved: await tallyOf(disk, mine.length, dryRun ? mine : keptIn),
    keptIn,
    stays: await tallyOf(disk, stays.length, filesIn(stays)),
    unknown: await tallyOf(disk, unknown.length, filesIn(unknown)),
    unsure: await tallyOf(
      disk,
      unsure.length,
      filesIn(unsure).filter((path) => !mine.includes(path))
    ),
    refused: refused.length,
  };
  const isSilent = left.length + unsure.length === 0;
  return { goes: goes.map(({ unit }) => unit), mine: new Set(mine), left, unsure: new Set(unsure.map(({ note }) => note)), ...(isSilent ? {} : { words: told }) };
};

// What a prune does with files that are of no old unit: the shared pictures that no unit shows any more, and what an earlier prune
// owed. `waits`: files that stay, which the next prune has to look at again.
export type SortedFiles = {
  readonly goes: ReadonlyArray<string>;
  readonly mine: ReadonlyArray<string>;
  readonly waits: ReadonlyArray<string>;
  readonly left: ReadonlyArray<PruneLine>;
  readonly words?: PrunedWords;
};

type FileFate = {
  readonly path: string;
  readonly fate: 'goes' | 'unsure' | 'moved' | 'unknown' | 'unread' | 'refused';
  readonly keptIn?: string;
  readonly line?: PruneLine;
  readonly bytes: number;
};

const fateOf = async ({ disk, words }: Required<PruneWordsDeps>, path: string, { dryRun, deleteUnknown = false }: SortRules): Promise<FileFate> => {
  const [standing, bytes] = [await words.judge(path), (await disk.sizeOf(path)) ?? 0];
  const inKb = relativeTo(words.kbRoot, path);
  if (standing === 'unknown') {
    return deleteUnknown && (await words.letGo(path)) ? { path, fate: 'unsure', bytes } : { path, fate: 'unknown', bytes, line: lineOf(inKb, NOT_KNOWN) };
  }
  if (standing === 'unread') return { path, fate: 'unread', bytes, line: lineOf(inKb, NOT_READ) };
  if (standing !== 'changed') return { path, fate: 'goes', bytes };
  if (dryRun) return { path, fate: 'moved', bytes, line: lineOf(inKb, MOVES) };
  const kept = await words.keepAside([path]);
  return kept.ok ? { path, fate: 'moved', bytes, line: lineOf(inKb, MOVES), keptIn: kept.value[0] } : { path, fate: 'refused', bytes, line: lineOf(inKb, notMoved(kept.error)) };
};

export const sortFiles = async (deps: PruneWordsDeps, paths: ReadonlyArray<string>, rules: SortRules): Promise<SortedFiles> => {
  const { disk, words } = deps;
  if (words === undefined) return { goes: paths, mine: [], waits: [], left: [] };
  const all: FileFate[] = [];
  // A file that a stopped run left half-way holds no words, and goes at any time.
  for (const path of paths) all.push(isLeftover(path) ? { path, fate: 'goes', bytes: 0 } : await fateOf({ disk, words }, path, rules));
  const of = (...fates: ReadonlyArray<FileFate['fate']>): ReadonlyArray<FileFate> => all.filter(({ fate }) => fates.includes(fate));
  const tally = (some: ReadonlyArray<FileFate>): Tally => ({ count: some.length, bytes: some.reduce((sum, { bytes }) => sum + bytes, 0) });
  const pathsOf = (some: ReadonlyArray<FileFate>): ReadonlyArray<string> => some.map(({ path }) => path);
  const told: PrunedWords = {
    ...NO_WORDS,
    moved: tally(of('moved')),
    keptIn: of('moved').flatMap(({ keptIn }) => keptIn ?? []),
    unknown: tally(of('unknown')),
    unsure: tally(of('unsure')),
    unread: tally(of('unread')),
    refused: of('refused').length,
  };
  return {
    goes: pathsOf(of('goes', 'unsure')),
    mine: pathsOf(of('moved')),
    waits: pathsOf(of('unknown', 'unread', 'refused')),
    left: all.flatMap(({ line }) => line ?? []),
    ...(of('goes').length === all.length ? {} : { words: told }),
  };
};

// The files that a run put out of the way and did not name, since it was stopped or the disk refused what comes after. `done`: what
// this prune says already.
export const unnamedMoves = async ({ disk, words }: PruneWordsDeps, done: ReadonlyArray<SourcePruned>): Promise<ReadonlyArray<SourcePruned>> => {
  if (words === undefined) return [];
  const named = new Set(done.flatMap((source) => source.words?.keptIn ?? []));
  const moves = (await words.unnamed()).filter(({ to }) => !named.has(`${words.kbRoot}/${to}`));
  if (moves.length === 0) return [];
  const keptIn = moves.map(({ to }) => `${words.kbRoot}/${to}`);
  const told: PrunedWords = { ...NO_WORDS, keptIn, earlier: await tallyOf(disk, moves.length, keptIn) };
  const lines = moves.map(({ from, to }) => lineOf(from, `${MOVED_BEFORE} ${to}`));
  return [{ source: 'earlier run', pruned: 0, kept: 0, bytes: 0, stuck: 0, lines, words: told }];
};
