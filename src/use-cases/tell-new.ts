import type { NewSources } from '../domain/new-sources.ts';
import { isPartial } from '../domain/update-scope.ts';
import type { HoldStore } from './hold-store.ts';
import type { LookForNew, Seen } from './look-for-new.ts';
import type { Logger } from './ports/logger.ts';
import type { Wait } from './ports/wait.ts';
import type { UpdateInput, UpdateWhenStale } from './update-when-stale.ts';

export type TellNewDeps = {
  readonly look: LookForNew;
  // What the file says now.
  readonly newSources: () => Promise<NewSources | undefined>;
  // Says how many sources are new, when there is one or more.
  readonly show: (count: number) => void;
  readonly wait: Wait;
  readonly logger: Logger;
  // The sources used up the time of the run. The look then waits for a later update. Absent, there is always time.
  readonly isSpent?: () => boolean;
};

export type FinishedRun = { readonly input: UpdateInput; readonly ran: Awaited<ReturnType<UpdateWhenStale>>; readonly hold: HoldStore };

// Comes after the run let the knowledge base go.
export type TellNew = (run: FinishedRun) => Promise<void>;

// Only after a full update that got to its end and ran a source: the copy never waits for the look, and a caller that asks
// for some kinds often does not pay for it.
const isFullUpdate = ({ input, ran }: FinishedRun): boolean => ran.ok && ran.value.length > 0 && input.command === 'update' && !input.dryRun && !isPartial(input.scope ?? {});

const HOLD_TRIES = 6;
const BETWEEN_TRIES_MS = 10_000;

// Another run can have the knowledge base by now. When it does not let go in a minute, what the look saw is lost, and the
// next update looks again.
const kept = async (deps: TellNewDeps, hold: HoldStore, seen: Seen, triesLeft = HOLD_TRIES): Promise<void> => {
  // Only the file of the new sources: what this run remembers of the notes can be older than what another run wrote since.
  const held = await hold('update', async () => deps.look.keep(seen));
  if (held.ok) return;
  if (held.error.kind !== 'held' || triesLeft === 1) return deps.logger.warn('new-sources.not-kept', { cause: held.error.kind });
  await deps.wait(BETWEEN_TRIES_MS);
  await kept(deps, hold, seen, triesLeft - 1);
};

export const createTellNew =
  (deps: TellNewDeps): TellNew =>
  async (run) => {
    if (!isFullUpdate(run)) return;
    const seen = deps.isSpent?.() === true ? undefined : await deps.look.ask({ concurrency: run.input.concurrency });
    if (seen !== undefined) await kept(deps, run.hold, seen);
    const count = (await deps.newSources())?.new.length ?? 0;
    if (count > 0) deps.show(count);
  };
