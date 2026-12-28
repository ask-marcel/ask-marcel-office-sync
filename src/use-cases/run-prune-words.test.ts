import { describe, expect, it } from 'bun:test';
import type { SourcePruned } from '../domain/prune-summary.ts';
import { ok } from '../domain/result.ts';
import { renderPruneOwnWords } from '../presenter/render-prune.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import { showPruned } from './run-prune.ts';

const shownOf = (pruned: number, dryRun: boolean): ReadonlyArray<string> => {
  const prompt = createPromptFake([]);
  const mailbox: SourcePruned = { source: 'Mailbox', pruned, kept: 0, bytes: 10, stuck: 0, lines: [] };
  const view = { line: () => 'line', source: () => 'source', total: () => 'total', ownWords: renderPruneOwnWords };
  showPruned({ prompt, view }, ok([mailbox]), dryRun);
  return prompt.shown;
};

describe('what a prune says of the words of a person', () => {
  it('is that they go with the notes, before and after', () => {
    expect(shownOf(1, true)).toEqual(['source', 'total', 'A note that you changed yourself is not deleted: it goes to _archive/kept/, or stays where it is.']);
    expect(shownOf(1, false)).toEqual(['source', 'total', 'No note that ask-marcel-office-sync knows you changed was deleted: it is in _archive/kept/, or where it was.']);
  });

  it('is nothing when it deleted no note', () => {
    expect(shownOf(0, false)).toEqual(['source', 'total']);
  });
});
