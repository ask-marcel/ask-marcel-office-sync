// One line of a dry run: a unit to prune and why it is old, or an old unit that stays and why.
export type PruneLine = { readonly action: 'prune' | 'keep'; readonly path: string; readonly why: string };

// How many of them, and their bytes.
export type Tally = { readonly count: number; readonly bytes: number };

// What a prune did with old notes and files because of the words of a person, or of a doubt about them.
export type PrunedWords = {
  // Files that somebody changed, out of the way of each later prune, and where they are. A dry run gives no place.
  readonly moved: Tally;
  readonly keptIn: ReadonlyArray<string>;
  // Copies in the archive that somebody changed. They stay where they are.
  readonly stays: Tally;
  // Units that stay because no record says whether somebody wrote in them.
  readonly unknown: Tally;
  // Units and shared pictures that go although no record says it, since the person asked for that in this run.
  readonly unsure: Tally;
  // Units that stay because the disk refused to move such a file.
  readonly refused: number;
};

// What a prune did to one source: units deleted, old units kept by a rule, the bytes of the files
// deleted, the files that would not delete (written down for the next run), and the lines of a dry run.
export type SourcePruned = {
  readonly source: string;
  readonly pruned: number;
  readonly kept: number;
  readonly bytes: number;
  readonly stuck: number;
  readonly lines: ReadonlyArray<PruneLine>;
  // Absent when there was nothing of it.
  readonly words?: PrunedWords;
  // Why the prune could not look at this part, so it deleted nothing of it.
  readonly notLookedAt?: string;
};

const NONE: Tally = { count: 0, bytes: 0 };

export const NO_WORDS: PrunedWords = { moved: NONE, keptIn: [], stays: NONE, unknown: NONE, unsure: NONE, refused: 0 };

const added = (one: Tally, other: Tally): Tally => ({ count: one.count + other.count, bytes: one.bytes + other.bytes });

// Over all sources.
export const sumOfWords = (all: ReadonlyArray<Pick<SourcePruned, 'words'>>): PrunedWords =>
  all.reduce<PrunedWords>(
    (sum, { words = NO_WORDS }) => ({
      moved: added(sum.moved, words.moved),
      keptIn: [...sum.keptIn, ...words.keptIn],
      stays: added(sum.stays, words.stays),
      unknown: added(sum.unknown, words.unknown),
      unsure: added(sum.unsure, words.unsure),
      refused: sum.refused + words.refused,
    }),
    NO_WORDS
  );

// What the disk refused: files that would not delete, and units whose changed file would not move.
export const refusedOf = ({ stuck, words }: Pick<SourcePruned, 'stuck' | 'words'>): number => stuck + (words?.refused ?? 0);
