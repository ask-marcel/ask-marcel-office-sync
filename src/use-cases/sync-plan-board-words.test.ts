import { describe, expect, it } from 'bun:test';
import type { PlanTask } from '../domain/planner.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { killedAfter } from '../test-helpers/killed-files.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPlanReaderFake } from '../test-helpers/plan-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import type { Files } from './ports/files.ts';
import { createRepairs } from './repairs.ts';
import { withSteadyWrites } from './steady-files.ts';
import { createSyncPlan } from './sync-plan.ts';

const PLAN = { id: 'p1', title: 'Offsite', groupId: 'g1' };
const BOARD = 'kb/Planner/Offsite/_board.md';
const TASK: PlanTask = {
  ...{ id: 't1', title: 'Venue', bucketId: 'b1', orderHint: '1', percentComplete: 100, priority: 5, assigneeIds: [], labels: [], createdBy: '', etag: 'e1' },
  ...{ start: '', due: '2026-12-19', completed: '2026-12-19', created: '' },
};

const run = async (disk: Files, task: PlanTask, day: string): Promise<void> => {
  const [repairs, clock] = [createRepairs(), createClockFake(`2026-12-${day}T10:00:00Z`)];
  const reader = createPlanReaderFake({ plans: [PLAN], buckets: { p1: [{ id: 'b1', name: 'To do', orderHint: '1' }] }, tasks: { p1: [task] } });
  const files = withSteadyWrites(disk, { clock, kbRoot: 'kb', repairs });
  await createSyncPlan({ repairs, reader, files, clock, logger: createLoggerFake(), progress: createProgressFake(), kbRoot: 'kb' })({ plan: PLAN, dryRun: false, concurrency: 1 });
};

// A board with a wrong day of version 0.3.0, into which somebody wrote. A repair draws it again.
const written = async (): Promise<FilesFake> => {
  const files = createFilesFake();
  await run(files, { ...TASK, due: '2026-12-18', completed: '2026-12-18' }, '22');
  files.written.set(BOARD, (files.written.get(BOARD) ?? '').replace(/(\n# .*)/, '$1, says Ben'));
  return files;
};

describe('the words in a board that a repair draws again', () => {
  it('are in a copy when the run was killed after it saved the card, also when the card is another one in the next run', async () => {
    const counting = killedAfter(await written(), Infinity);
    await run(counting.files, TASK, '24');

    // The card and the record of it are the first two writes. Before them, the next run has no repair to go on with.
    for (let most = 2; most <= counting.writes(); most += 1) {
      const files = await written();
      await run(killedAfter(files, most).files, TASK, '24').catch(() => undefined);
      await run(files, { ...TASK, title: 'Venue and food', etag: 'e2' }, '25');
      const kept = [...files.written].filter(([path, text]) => path.endsWith('/_board.md') && text.includes(', says Ben'));
      expect([most, kept.length > 0]).toEqual([most, true]);
    }
    expect(counting.writes()).toBeGreaterThan(2);
  });
});
