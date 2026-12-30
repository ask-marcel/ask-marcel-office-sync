import { expect, it } from 'bun:test';
import { NOTHING_SEEN } from '../domain/new-sources.ts';
import { ok } from '../domain/result.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { item } from '../test-helpers/look-for-new-harness.ts';
import type { SourceRun } from './sync-site.ts';
import { createTellNew } from './tell-new.ts';

const RUN: SourceRun = {
  id: 't1',
  kind: 'team',
  source: 'Contoso',
  summary: { converted: 0, moved: 0, archived: 0, skipped: 0, failed: 1, queued: 0 },
  notes: { skipped: [], failed: [], givenUp: [], archived: [] },
};

const stepsOf = async (isSpent: boolean): Promise<ReadonlyArray<string>> => {
  const steps: string[] = [];
  await createTellNew({
    look: {
      ask: async () => {
        steps.push('ask');
        return undefined;
      },
      keep: async () => undefined,
    },
    newSources: async () => ({ ...NOTHING_SEEN, new: [{ ...item('t3'), kind: 'team', firstSeen: '' }] }),
    show: (count) => {
      steps.push(`show ${String(count)}`);
    },
    wait: async () => undefined,
    logger: createLoggerFake(),
    isSpent: () => isSpent,
  })({ input: { command: 'update', driveIds: [], maxBytes: 1, concurrency: 3, dryRun: false }, ran: ok([RUN]), hold: async (_command, work) => ok(await work()) });
  return steps;
};

it('looks for nothing new when the sources used up the time of the run, and still says what the last look found', async () => {
  expect([await stepsOf(true), await stepsOf(false)]).toStrictEqual([['show 1'], ['ask', 'show 1']]);
});
