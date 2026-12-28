import { describe, expect, it } from 'bun:test';
import { ok } from '../domain/result.ts';
import type { MarcelCommand } from '../infra/drive-reader-marcel.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import { buildDeps } from './build-deps.ts';
import { readConfig } from './config.ts';

type Ran = { readonly calls: ReadonlyArray<string>; readonly shown: ReadonlyArray<string> };

// One sync of a plan by the wired program, in Shanghai, with the calls for details and names that it made.
const run = async (files: FilesFake, now: string, text: string): Promise<Ran> => {
  const calls: string[] = [];
  const prompt = createPromptFake([]);
  const answering = (name: string, value: unknown): Readonly<Record<string, MarcelCommand>> => ({
    [name]: {
      execute: async () => {
        calls.push(name);
        return ok(value);
      },
    },
  });
  const deps = buildDeps(readConfig({ env: {}, interactive: false, timezone: 'Asia/Shanghai', machineTimezone: 'UTC' }), {
    ...{ files, logger: createLoggerFake(), prompt, clock: createClockFake(now) },
    api: {
      ...{ graph: {}, fs: {} },
      commands: {
        ...answering('get-planner-plan', { id: 'plan-1', title: 'Offsite' }),
        ...answering('list-planner-plans', { value: [{ id: 'plan-1', title: 'Offsite' }] }),
        ...answering('list-plan-buckets', { value: [] }),
        ...answering('list-plan-tasks', { value: [{ id: 't', title: 'Book', hasDescription: true, assignments: { sam: {} }, '@odata.etag': 'card' }] }),
        ...answering('get-planner-task-details', { description: text, '@odata.etag': text }),
        ...answering('get-planner-plan-details', { categoryDescriptions: {} }),
        ...answering('get-user', { displayName: 'Sam Lee' }),
      },
    },
  });
  await deps.runSync({ command: 'sync', driveIds: [], planId: 'plan-1', maxBytes: 1000, concurrency: 1, dryRun: false });
  return { calls: calls.filter((name) => name === 'get-planner-task-details' || name === 'get-user'), shown: prompt.shown.filter((line) => line.startsWith('cards:')) };
};

describe('the calls that the program makes for the cards of a plan', () => {
  it('are none for a card with no change until the next day of the person, which then finds a new text and says so', async () => {
    const files = createFilesFake({ directories: { kb: [] } });
    const first = await run(files, '2026-09-12T10:00:00Z', 'three rooms');
    const sameDay = await run(files, '2026-09-12T15:00:00Z', 'four rooms');
    // Midnight in Shanghai is 16:00 in UTC.
    const nextDay = await run(files, '2026-09-12T17:00:00Z', 'four rooms');

    expect([first, sameDay]).toEqual([
      { calls: ['get-planner-task-details', 'get-user'], shown: [] },
      { calls: [], shown: [] },
    ]);
    expect(nextDay).toEqual({ calls: ['get-planner-task-details', 'get-user'], shown: ['cards: 1 read again for the day, 1 with a change that the card did not show'] });
    expect([...files.written].find(([path]) => path.endsWith('Book.md'))?.[1]).toContain('four rooms');
  });
});
