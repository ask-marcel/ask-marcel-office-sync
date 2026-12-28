import type { Result } from '../domain/result.ts';
import type { SourceKind } from '../domain/sync-state.ts';
import type { PickerView } from './ports/picker-view.ts';
import type { Prompt } from './ports/prompt.ts';
import type { StepError } from './ports/step-error.ts';
import type { SourceRun } from './sync-site.ts';

export type SourceSecondsDeps = {
  // Milliseconds from any fixed moment. A clock that never goes back, so a change of the time of the
  // machine during a run cannot give a source fewer seconds than none.
  readonly now: () => number;
  readonly prompt: Pick<Prompt, 'show'>;
  readonly view: Pick<PickerView, 'sourceSeconds' | 'dayReads'>;
};

type SyncSource<I> = (input: I) => Promise<Result<SourceRun, StepError>>;

export type SourceSeconds = {
  // The same sync, with its time kept until the run shows it.
  readonly timed: <I>(kind: SourceKind, sync: SyncSource<I>) => SyncSource<I>;
  // One line for each source since the last time, in the order they ran, then one for the cards that were read for the day.
  readonly show: () => void;
};

const MS = 1_000;

// Where the minutes of a run go. A run gave one total, so nobody could tell which source to read less
// often. The listing of the sources, before the first of them runs, is in no line.
export const createSourceSeconds = (deps: SourceSecondsDeps): SourceSeconds => {
  let lines: ReadonlyArray<string> = [];
  let cards = { read: 0, untold: 0 };
  return {
    timed: (kind, sync) => async (input) => {
      const from = deps.now();
      const ran = await sync(input);
      lines = [...lines, deps.view.sourceSeconds((deps.now() - from) / MS, kind, ran.ok ? ran.value.source : undefined)];
      const { read, untold } = (ran.ok ? ran.value.dayReads : undefined) ?? { read: 0, untold: 0 };
      cards = { read: cards.read + read, untold: cards.untold + untold };
      return ran;
    },
    show: () => {
      for (const line of lines) deps.prompt.show(line);
      if (cards.read > 0) deps.prompt.show(deps.view.dayReads(cards.read, cards.untold));
      lines = [];
      cards = { read: 0, untold: 0 };
    },
  };
};
