import { NO_WORDS, sumOfWords } from '../domain/prune-summary.ts';
import type { PruneLine, PrunedWords, SourcePruned } from '../domain/prune-summary.ts';

const KB = 1024;
const MB = KB * KB;

// A size as a person reads it: bytes, then KB, then MB with one decimal.
export const renderBytes = (bytes: number): string => {
  if (bytes < KB) return `${bytes} bytes`;
  return bytes < MB ? `${(bytes / KB).toFixed(1)} KB` : `${(bytes / MB).toFixed(1)} MB`;
};

// The action padded, so the paths of a dry run start in one column.
export const renderPruneLine = (line: PruneLine): string => `  ${line.action.padEnd(5)}  ${line.path} (${line.why})`;

// What stays, or goes out of the way, because somebody wrote in it or because nobody knows. Nothing when there is none of it.
const wordsIn = ({ moved, stays, unknown, unsure, unread, earlier, refused }: PrunedWords, dryRun: boolean): string => {
  const verb = dryRun ? 'to move' : 'moved';
  return [
    unsure.count === 0 ? '' : `, with ${unsure.count} of which nobody knows whether somebody wrote in them (${renderBytes(unsure.bytes)})`,
    moved.count === 0 ? '' : `, ${moved.count} changed by hand ${verb} to _archive/kept/ (${renderBytes(moved.bytes)})`,
    stays.count === 0 ? '' : `, ${stays.count} changed by hand and kept (${renderBytes(stays.bytes)})`,
    unknown.count === 0 ? '' : `, ${unknown.count} kept since nobody knows whether somebody wrote in them (${renderBytes(unknown.bytes)})`,
    unread.count === 0 ? '' : `, ${unread.count} kept since the record of their texts is damaged or cannot be read (${renderBytes(unread.bytes)})`,
    earlier.count === 0 ? '' : `, ${earlier.count} changed by hand that an earlier run had moved to _archive/kept/ (${renderBytes(earlier.bytes)})`,
    refused === 0 ? '' : `, ${refused} changed by hand not moved, so kept for the next prune`,
  ].join('');
};

const counts = (pruned: number, kept: number, bytes: number, stuck: number, dryRun: boolean, words: PrunedWords = NO_WORDS): string => {
  const told = wordsIn(words, dryRun);
  const done = dryRun ? `${pruned} to prune, ${kept} kept by a rule, ${renderBytes(bytes)} to free` : `${pruned} pruned, ${kept} kept by a rule, ${renderBytes(bytes)} freed`;
  if (stuck === 0) return `${done}${told}`;
  const files = stuck === 1 ? 'file' : 'files';
  return `${done}${told}, ${stuck} ${files} not deleted (kept in .sync-aside.json for the next run)`;
};

export const renderPruneSource = (pruned: SourcePruned, dryRun: boolean): string =>
  pruned.notLookedAt === undefined
    ? `${pruned.source}: ${counts(pruned.pruned, pruned.kept, pruned.bytes, pruned.stuck, dryRun, pruned.words)}`
    : `${pruned.source}: not looked at in this prune, and the next one looks again (${pruned.notLookedAt})`;

const MINE_STAYS = 'A note that you changed yourself is not deleted: it goes to _archive/kept/, or stays where it is.';
const MINE_STAYED = 'No note that ask-marcel-office-sync knows you changed was deleted: it is in _archive/kept/, or where it was.';

// Microsoft 365 has the note itself, and nobody has what a person wrote into it. `unsure`: notes go of which nobody knows.
export const renderPruneOwnWords = (dryRun: boolean, unsure: boolean): string => {
  if (dryRun) return unsure ? `${MINE_STAYS} Of the notes that nobody knows about, what you wrote into them would be deleted too.` : MINE_STAYS;
  return unsure ? `${MINE_STAYED} Of the notes that nobody knew about, what you had written into them was deleted too.` : MINE_STAYED;
};

export const renderPruneTotal = (all: ReadonlyArray<SourcePruned>, dryRun: boolean): string => {
  const sum = (field: 'pruned' | 'kept' | 'bytes' | 'stuck'): number => all.reduce((total, one) => total + one[field], 0);
  return `${dryRun ? 'prune (dry run)' : 'prune'}: ${counts(sum('pruned'), sum('kept'), sum('bytes'), sum('stuck'), dryRun, sumOfWords(all))}`;
};
