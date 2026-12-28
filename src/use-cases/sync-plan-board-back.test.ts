import { describe, expect, it } from 'bun:test';
import type { PlanTask } from '../domain/planner.ts';
import { err } from '../domain/result.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { killedAfter } from '../test-helpers/killed-files.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPlanReaderFake } from '../test-helpers/plan-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import type { Files } from './ports/files.ts';
import { createSyncPlan } from './sync-plan.ts';

// The board shows each card as it is now. Its note can be behind, when Microsoft or the disk refused it. When such a card goes
// back to what it was, its note is right again, and the board must follow.

const BOARD = 'kb/Planner/Move/_board.md';
const PLAN = { id: 'p1', title: 'Move', groupId: 'g1' };

const card = (title: string): PlanTask => ({
  ...{ id: 't1', title, bucketId: 'b', orderHint: '1', percentComplete: 0, priority: 5, start: '', due: '', completed: '', created: '', assigneeIds: [], labels: [] },
  ...{ createdBy: '', etag: `of ${title}` },
});

type Turn = { readonly title?: string; readonly hour: string; readonly isRefused?: boolean; readonly disk?: Files };

// With no title, the card is not in the plan.
const sync = async (files: FilesFake, { title, hour, isRefused = false, disk = files }: Turn): Promise<number> => {
  const reader = createPlanReaderFake({
    buckets: { p1: [{ id: 'b', name: 'To do', orderHint: '1' }] },
    tasks: { p1: title === undefined ? [] : [card(title)] },
    failDetailsOf: isRefused ? ['t1'] : [],
  });
  const from = files.writeLog.length;
  const deps = { files: disk, clock: createClockFake(`2026-09-12T${hour}:00:00Z`), logger: createLoggerFake(), progress: createProgressFake(), kbRoot: 'kb' };
  await createSyncPlan({ reader, ...deps })({ plan: PLAN, dryRun: false, concurrency: 1 });
  return files.writeLog.slice(from).filter((path) => path === BOARD).length;
};

const boardOf = (files: FilesFake): string => files.written.get(BOARD) ?? '';

const copied = async (): Promise<FilesFake> => {
  const files = createFilesFake();
  await sync(files, { title: 'Book', hour: '06' });
  return files;
};

describe('the board of a plan, when a card goes back to what it was', () => {
  it('shows it as it is again after Microsoft refused the card between', async () => {
    const files = await copied();
    await sync(files, { title: 'Call', hour: '08', isRefused: true });
    expect(boardOf(files)).toContain('[Call]');

    await sync(files, { title: 'Book', hour: '10' });

    expect(boardOf(files)).toContain('[Book]');
    expect(await sync(files, { title: 'Book', hour: '12' })).toBe(0);
  });

  it('shows it as it is again after the disk refused its note until the run had no try left', async () => {
    const files = await copied();
    const disk: Files = {
      ...files,
      writeText: async (path, text) => (path.endsWith('/Call.md') ? err({ kind: 'write-failed', path, message: 'open in Word' }) : files.writeText(path, text)),
    };
    for (const hour of ['07', '08', '09', '10']) await sync(files, { title: 'Call', hour, disk });
    expect(boardOf(files)).toContain('[Call]');

    await sync(files, { title: 'Book', hour: '12' });

    expect(boardOf(files)).toContain('[Book]');
  });

  it('shows it as it is again, whichever write was the last of the run between', async () => {
    const whole = await copied();
    const counting = killedAfter(whole, Infinity);
    await sync(whole, { title: 'Call', hour: '08', isRefused: true, disk: counting.files });

    for (let most = 1; most <= counting.writes(); most += 1) {
      const files = await copied();
      await sync(files, { title: 'Call', hour: '08', isRefused: true, disk: killedAfter(files, most).files }).catch(() => undefined);
      await sync(files, { title: 'Book', hour: '10' });
      expect([most, boardOf(files).includes('[Book]')]).toEqual([most, true]);
    }
  });

  it('has no line for a new card that Microsoft refused and that was deleted then', async () => {
    const files = createFilesFake();
    await sync(files, { hour: '06' });
    await sync(files, { title: 'Book', hour: '08', isRefused: true });
    expect(boardOf(files)).toContain('[Book]');

    await sync(files, { hour: '10' });

    expect(boardOf(files)).not.toContain('[Book]');
  });

  it('is not drawn again when only the read of the day was refused', async () => {
    const files = await copied();
    await sync(files, { title: 'Book', hour: '08', isRefused: true });
    expect(await sync(files, { title: 'Book', hour: '10' })).toBe(0);
  });
});
