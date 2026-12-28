import type { MovedAside } from '../domain/moved-aside.ts';
import { asCompared, asSpelled, sourceFolderOf } from '../domain/new-notes.ts';
import type { Files } from './ports/files.ts';

export type BringBackDeps = {
  readonly disk: Pick<Files, 'exists'>;
  // Moves a file through all layers, so that each of them knows where it is.
  readonly move: Files['move'];
  // Whether a run that was stopped wrote the text that this move put away. The record does not know such a text.
  readonly isOfStop: (move: MovedAside) => Promise<boolean>;
  // The names in the records of these folders, as they are written, or nothing when one of them does not read. `saved`: the ones that
  // this run saved.
  readonly namesIn: (folders: ReadonlySet<string>, saved: ReadonlySet<string>) => Promise<ReadonlySet<string> | undefined>;
  readonly kbRoot: string;
};

// `back`: the files that are in their place again. `waits`: the moves that a later run looks at again.
export type BroughtBack = { readonly back: ReadonlyArray<string>; readonly waits: ReadonlyArray<MovedAside> };

const NOTHING: BroughtBack = { back: [], waits: [] };

// Looks after a source at the files that a stopped run moved under the archive. A file that the record still names is missing when it is
// not at its place: the run that moved it was stopped before it saved, and the item did not change
// since then. When a path was moved more than once, a text that a stopped run wrote there comes last: it can be of another item. Of the others,
// the last move is the first to be looked at. A file that somebody deleted has no line.
export const createBringBack =
  ({ disk, move, isOfStop, namesIn, kbRoot }: BringBackDeps) =>
  async (moves: ReadonlyArray<MovedAside>, saved: ReadonlySet<string>): Promise<BroughtBack> => {
    if (moves.length === 0) return NOTHING;
    const names = await namesIn(new Set(moves.map(({ path }) => sourceFolderOf(path))), saved);
    if (names === undefined) return { back: [], waits: moves };
    const like = Map.groupBy(names, asCompared);
    const isThere = async (path: string): Promise<boolean | undefined> => {
      const there = await disk.exists(`${kbRoot}/${path}`);
      return there.ok ? there.value : undefined;
    };
    // Whether the file is owed to its place. Not known when the disk does not say it.
    const isOwed = async ({ path, aside }: MovedAside): Promise<boolean | undefined> => {
      // With two names that differ only in their capitals, nobody knows on which disk they are one file.
      if (!names.has(asSpelled(path)) || like.get(asCompared(path))?.length !== 1) return false;
      const isTaken = await isThere(path);
      if (isTaken === undefined) return undefined;
      return isTaken ? false : isThere(aside);
    };
    const inTurn = async (): Promise<ReadonlyArray<MovedAside>> => {
      const [known, ofStop]: [MovedAside[], MovedAside[]] = [[], []];
      for (const one of moves.toReversed()) {
        const isAlone = moves.filter(({ path }) => path === one.path).length === 1;
        (!isAlone && (await isOfStop(one)) ? ofStop : known).push(one);
      }
      return [...known, ...ofStop];
    };
    const back: string[] = [];
    const waits: MovedAside[] = [];
    for (const one of await inTurn()) {
      const owed = await isOwed(one);
      if (owed === false) continue;
      const moved = owed === true && (await move(`${kbRoot}/${one.aside}`, `${kbRoot}/${one.path}`)).ok;
      if (moved) back.push(one.path);
      else waits.push(one);
    }
    return { back, waits };
  };
