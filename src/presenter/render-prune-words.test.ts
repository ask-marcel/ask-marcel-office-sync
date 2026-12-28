import { describe, expect, it } from 'bun:test';
import { NO_WORDS } from '../domain/prune-summary.ts';
import type { PrunedWords, SourcePruned } from '../domain/prune-summary.ts';
import { renderPruneOwnWords, renderPruneSource, renderPruneTotal } from './render-prune.ts';

const mailbox: SourcePruned = { source: 'Mailbox', pruned: 12, kept: 3, bytes: 2048, stuck: 0, lines: [] };
const withWords = (words: Partial<PrunedWords>, more: Partial<SourcePruned> = {}): SourcePruned => ({ ...mailbox, ...more, words: { ...NO_WORDS, ...words } });

describe('what a prune says of the files that somebody changed', () => {
  it('is how many it moves and how large they are, in a dry run and after it', () => {
    const pruned = withWords({ moved: { count: 2, bytes: 1024 } });

    expect(renderPruneSource(pruned, true)).toBe('Mailbox: 12 to prune, 3 kept by a rule, 2.0 KB to free, 2 changed by hand to move to _archive/kept/ (1.0 KB)');
    expect(renderPruneSource(pruned, false)).toBe('Mailbox: 12 pruned, 3 kept by a rule, 2.0 KB freed, 2 changed by hand moved to _archive/kept/ (1.0 KB)');
  });

  it('is what stays in the archive, what nobody knows, and what the disk refused, before the files that were not deleted', () => {
    const pruned = withWords({ stays: { count: 4, bytes: 10 }, unknown: { count: 40, bytes: 20 }, refused: 1 }, { stuck: 1 });

    expect(renderPruneSource(pruned, false)).toBe(
      'Mailbox: 12 pruned, 3 kept by a rule, 2.0 KB freed, 4 changed by hand and kept (10 bytes), 40 kept since nobody knows whether somebody wrote in them (20 bytes), ' +
        '1 changed by hand not moved, so kept for the next prune, 1 file not deleted (kept in .sync-aside.json for the next run)'
    );
  });

  it('adds up over the sources, also with one that has nothing of it', () => {
    const one = withWords({ moved: { count: 1, bytes: 1 }, stays: { count: 2, bytes: 2 }, unknown: { count: 3, bytes: 3 }, refused: 4 });

    expect(renderPruneTotal([one, mailbox, one], false)).toBe(
      'prune: 36 pruned, 9 kept by a rule, 6.0 KB freed, 2 changed by hand moved to _archive/kept/ (2 bytes), 4 changed by hand and kept (4 bytes), ' +
        '6 kept since nobody knows whether somebody wrote in them (6 bytes), 8 changed by hand not moved, so kept for the next prune'
    );
  });

  it('names those that go although nobody knows first, so they do not read as the changed ones', () => {
    const words = { ...NO_WORDS, unsure: { count: 33, bytes: 2048 }, moved: { count: 50, bytes: 1024 } };
    const source = { source: 'Mailbox', pruned: 40, kept: 0, bytes: 4096, stuck: 0, lines: [], words };

    expect(renderPruneSource(source, true)).toBe(
      'Mailbox: 40 to prune, 0 kept by a rule, 4.0 KB to free, with 33 of which nobody knows whether somebody wrote in them (2.0 KB), 50 changed by hand to move to _archive/kept/ (1.0 KB)'
    );
  });

  it('names what a damaged record keeps, and what an earlier run had moved', () => {
    const source = {
      source: 'Mailbox',
      pruned: 0,
      kept: 0,
      bytes: 0,
      stuck: 0,
      lines: [],
      words: { ...NO_WORDS, unread: { count: 5, bytes: 1024 }, earlier: { count: 2, bytes: 10 } },
    };

    expect(renderPruneTotal([source, source], false)).toBe(
      'prune: 0 pruned, 0 kept by a rule, 0 bytes freed, 10 kept since the record of their texts is damaged or cannot be read (2.0 KB), ' +
        '4 changed by hand that an earlier run had moved to _archive/kept/ (20 bytes)'
    );
  });

  it('says in the last sentence what becomes of the words in them', () => {
    expect(renderPruneOwnWords(true, true)).toBe(
      'A note that you changed yourself is not deleted: it goes to _archive/kept/, or stays where it is. Of the notes that nobody knows about, what you wrote into them would be deleted too.'
    );
    expect(renderPruneOwnWords(false, true)).toBe(
      'No note that ask-marcel-office-sync knows you changed was deleted: it is in _archive/kept/, or where it was. Of the notes that nobody knew about, what you had written into them was deleted too.'
    );
  });
});
