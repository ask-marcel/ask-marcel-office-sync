// A prune of the wired program, that can be killed at a step or meet a file that another program holds.
import { buildDeps } from '../composition/build-deps.ts';
import { readConfig } from '../composition/config.ts';
import { pruneExitCode } from '../composition/exit-code.ts';
import type { PruneKind } from '../domain/prune-settings.ts';
import { ok } from '../domain/result.ts';
import type { Files } from '../use-cases/ports/files.ts';
import { createClockFake } from './clock-fake.ts';
import type { FilesFake } from './files-fake.ts';
import { createLoggerFake } from './logger-fake.ts';
import { createProgressFake } from './progress-fake.ts';
import { createPromptFake } from './prompt-fake.ts';
import { createPruneDiskFake } from './prune-disk-fake.ts';

export type Stop = { readonly most: number; steps: number };

// Counts each change of the disk, and lets nothing more through once there were so many.
const step = async <T>(stop: Stop, work: () => Promise<T>): Promise<T> => {
  if (stop.steps >= stop.most) throw new Error('killed');
  stop.steps += 1;
  return work();
};

export type Pruned = { readonly exit: number | 'killed'; readonly shown: string; readonly rows: string };

// `held`: a file that another program holds open. `refuse`: one that the disk does not write. `slow`: a disk that takes a
// moment for each write.
export type PruneOptions = {
  readonly dryRun?: boolean;
  readonly stop?: Stop;
  readonly held?: string;
  readonly refuse?: string;
  readonly slow?: boolean;
  readonly skip?: ReadonlyArray<PruneKind>;
  readonly keepList?: ReadonlyArray<string>;
  readonly deleteUnknown?: boolean;
};

export const prune = async (files: FilesFake, options: PruneOptions = {}): Promise<Pruned> => {
  const { dryRun = false, stop = { most: Infinity, steps: 0 }, held, skip = [], keepList = [], refuse, slow = false, deleteUnknown = false } = options;
  const rows: string[] = [];
  const prompt = createPromptFake([]);
  const disk: Files = {
    ...files,
    writeText: async (path, text) =>
      step(stop, async () => {
        if (slow) await Bun.sleep(1);
        return path === refuse ? { ok: false, error: { kind: 'write-failed', path, message: 'the disk is full' } } : files.writeText(path, text);
      }),
    writeBytes: async (path, bytes) => step(stop, async () => files.writeBytes(path, bytes)),
    move: async (from, to) =>
      step(stop, async () => (from === held ? { ok: false, error: { kind: 'write-failed', path: from, message: 'open in another program' } } : files.move(from, to))),
  };
  const fake = createPruneDiskFake(files);
  const { runPrune } = buildDeps(readConfig({ env: {}, interactive: false, timezone: 'UTC', machineTimezone: 'UTC' }), {
    files: disk,
    pruneDisk: { ...fake, remove: async (path) => step(stop, async () => fake.remove(path)) },
    runFolders: {
      appendText: async (_, text) => {
        rows.push(text);
        return ok(undefined);
      },
      removeFolder: async () => ok(undefined),
    },
    prompt,
    logger: createLoggerFake(),
    progress: createProgressFake(),
    clock: createClockFake('2026-12-02T10:00:00Z'),
    api: { graph: {}, fs: {}, sleep: async () => undefined, commands: {} },
  });
  const outcome = await runPrune({ days: 7, dryRun, skip, keepFolders: [], keepList: new Set(keepList), deleteUnknown }).then(pruneExitCode, () => 'killed' as const);
  return { exit: outcome, shown: prompt.shown.join('\n'), rows: rows.join('') };
};
