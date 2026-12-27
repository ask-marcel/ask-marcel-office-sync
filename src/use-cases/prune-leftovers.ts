import { LEFTOVER_FILES, isLeftover } from '../domain/leftover-file.ts';
import { limitDay } from '../domain/prune-rule.ts';
import { isBefore } from '../domain/sync-window.ts';
import type { Logger } from './ports/logger.ts';
import { deleteAll } from './prune-steps.ts';
import type { PruneStepsDeps, SourcePruned } from './prune-steps.ts';

export type PruneLeftoversDeps = PruneStepsDeps & { readonly kbRoot: string; readonly logger: Logger; readonly today: () => string };

const LEFT_BY = 'left by a run that was stopped during a write';

// A file that was written yesterday or today can be of a run on another computer that still works.
const QUIET_DAYS = 1;

// The files that killed runs left beside the notes, with the text of what they wrote. No state names them, so no source
// deletes them with its units: an old mail would stay on the disk in one of them after its note is gone. They go whatever
// the prune leaves out, since none of them is a note. None when there is none.
export const pruneLeftovers = async (deps: PruneLeftoversDeps, dryRun: boolean): Promise<ReadonlyArray<SourcePruned>> => {
  const listed = await deps.disk.tree(deps.kbRoot);
  if (!listed.ok) {
    deps.logger.warn('prune.leftovers-unread', { cause: listed.error.kind });
    return [{ source: LEFTOVER_FILES, pruned: 0, kept: 0, bytes: 0, stuck: 0, lines: [], notLookedAt: listed.error.message }];
  }
  const limit = limitDay(QUIET_DAYS, deps.today());
  const old = listed.value.filter(({ path, modified }) => isLeftover(path) && isBefore(modified, limit));
  if (old.length === 0) return [];
  const paths = old.map(({ path }) => path);
  const stuck = dryRun ? 0 : await deleteAll(deps, deps.kbRoot, paths);
  const lines = paths.map((path) => ({ action: 'prune' as const, path: path.slice(deps.kbRoot.length + 1), why: LEFT_BY }));
  return [{ source: LEFTOVER_FILES, pruned: old.length, kept: 0, bytes: old.reduce((sum, { size }) => sum + size, 0), stuck, lines }];
};
