import type { PruneLine, SourcePruned } from '../prune-steps.ts';

// The words a prune shows: one line for each unit of a dry run, one summary line for each source, and
// one total line.
export type PruneView = {
  readonly line: (line: PruneLine) => string;
  readonly source: (pruned: SourcePruned, dryRun: boolean) => string;
  readonly total: (pruned: ReadonlyArray<SourcePruned>, dryRun: boolean) => string;
  // What becomes of the words that a person wrote into a note. `unsure`: notes go of which nobody knows whether there are any.
  readonly ownWords?: (dryRun: boolean, unsure: boolean) => string;
};
