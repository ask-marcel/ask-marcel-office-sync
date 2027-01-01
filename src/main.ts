#!/usr/bin/env bun
import { resolve } from 'node:path';
import { version } from '../package.json';
import { buildDeps } from './composition/build-deps.ts';
import type { BuiltDeps } from './composition/build-deps.ts';
import { EXIT_BAD_OPTIONS, EXIT_DONE, EXIT_LOCKED, EXIT_STOPPED, exitCodeOf, exitCodeOfGet, pruneExitCode } from './composition/exit-code.ts';
import { runLeaveOut } from './composition/leave-out.ts';
import { preparePrune } from './composition/prune-plan.ts';
import type { PreparedPrune } from './composition/prune-plan.ts';
import { dayIn } from './domain/zoned-day.ts';
import { readKeptConfig } from './composition/kept-zone.ts';
import { OLD_LOCK_FILE, takeOverOldFiles } from './composition/old-names.ts';
import { readConfig } from './composition/config.ts';
import type { Config, ConfigInput } from './composition/config.ts';
import { asksAPerson, asksMailAlone, lockCommand, parseOptions, timeLimitOf, USAGE } from './composition/options.ts';
import type { Options } from './composition/options.ts';
import { MB, runInputOf } from './composition/run-input.ts';
import { stoppedLine } from './composition/stopped-line.ts';
import { LEFT_OUT_LOCK } from './domain/left-out-mail.ts';
import { LOCK_FILE } from './domain/store-lock.ts';
import { formatError } from './domain/utilities/format-error.ts';
import { createSystemClock } from './infra/clock-system.ts';
import { createBunFiles } from './infra/files-bun.ts';
import { createLockBeat } from './infra/lock-beat.ts';
import { createLockFileAt, processAlive } from './infra/lock-file.ts';
import { createProcessStart } from './infra/process-start.ts';
import { moveToNew } from './infra/move-new.ts';
import { readableReason } from './domain/report.ts';
import { printLine, printNotice } from './infra/output.ts';
import { createStderrStatus } from './infra/progress-bar.ts';
import { createLockGuard } from './use-cases/lock-guard.ts';
import { createHoldStore } from './use-cases/hold-store.ts';
import type { HoldStore } from './use-cases/hold-store.ts';

// How a command ended, and what it still does when the knowledge base is free for another run.
type Ended = { readonly code: number; readonly after?: (hold: HoldStore) => Promise<void> };

// The exit code of a run that the files under the old name stop, or nothing when the run can go on. Only
// a run that holds the knowledge base asks: of two starts, the second could take what the first one left
// at the old name for the settings.
const refusedByOldFiles = async (kbRoot: string): Promise<number | undefined> => {
  const taken = await takeOverOldFiles({ files: { ...createBunFiles(), move: moveToNew }, oldLock: createLockFileAt(`${kbRoot}/${OLD_LOCK_FILE}`), alive: processAlive, kbRoot });
  if (taken.ok) return undefined;
  printLine(taken.error.message);
  return taken.error.kind === 'held' ? EXIT_LOCKED : EXIT_STOPPED;
};

type BeforeWrite = () => Promise<void>;

// The settings are read here, after a run that writes gave them their new name.
const start = async (options: { readonly value: Options }, input: ConfigInput, beforeWrite?: BeforeWrite): Promise<Ended> => {
  const config = await readKeptConfig(input, createBunFiles());
  const pruning = await preparePrune(options.value, config.kbRoot, createBunFiles(), dayIn(new Date().toISOString(), config.timezone));
  if (pruning.ok) return work(options, config, pruning.value, beforeWrite);
  printLine(pruning.error);
  return { code: EXIT_BAD_OPTIONS };
};

// Another run works in the knowledge base now, so this one ends as a run that finds it held.
const stopAsHeld = (message: string): void => {
  printLine(message);
  process.exit(EXIT_LOCKED);
};

const leaveOut = async (options: Options, input: ConfigInput): Promise<number> => {
  const { kbRoot, timezone } = await readKeptConfig(input, createBunFiles());
  const [lockPath, clock] = [`${kbRoot}/${LEFT_OUT_LOCK}`, createSystemClock()];
  const signs = { alive: processAlive, start: createProcessStart(), beat: createLockBeat(lockPath) };
  const hold = createHoldStore({ ...signs, lock: createLockFileAt(lockPath), show: createStderrStatus(), pid: process.pid, clock, kbRoot, file: LEFT_OUT_LOCK });
  const { text, code } = await runLeaveOut({ files: createBunFiles(), clock, kbRoot, timezone, hold, wait: async (ms) => Bun.sleep(ms) }, options);
  printLine(text);
  return code;
};

const run = async (): Promise<number> => {
  const options = parseOptions(process.argv.slice(2));
  if (!options.ok) {
    printLine(`${options.error.message}\n\n${USAGE}`);
    return EXIT_BAD_OPTIONS;
  }
  // Asked for, so answering it is success. It used to fall to the branch above and exit 2, which
  // reads as a broken install to anything that checks.
  if (options.value.help) {
    printLine(USAGE);
    return EXIT_DONE;
  }
  if (options.value.version === true) {
    printLine(version);
    return EXIT_DONE;
  }
  const input: ConfigInput = {
    env: process.env,
    out: options.value.out,
    platform: process.platform,
    resolvePath: resolve,
    getsOne: options.value.command === 'get',
    interactive: asksAPerson(options.value),
    timezone: options.value.timezone,
    convertTimeoutSeconds: options.value.convertTimeoutSeconds,
    timeLimitMinutes: timeLimitOf(options.value, process.stdout.isTTY === true),
    isMailAlone: asksMailAlone(options.value),
    machineTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
  const { kbRoot, rootRefusal } = readConfig(input);
  if (rootRefusal !== undefined) {
    printLine(rootRefusal);
    return EXIT_BAD_OPTIONS;
  }
  if (options.value.command === 'leave-out') return leaveOut(options.value, input);
  // A dry run writes nothing, so it moves no file and no lock stops it.
  const command = lockCommand(options.value);
  if (command === undefined) return (await start(options, input)).code;
  // One ask-marcel-office-sync process on one knowledge base: a run that writes holds it until its end.
  const lockPath = `${kbRoot}/${LOCK_FILE}`;
  const signs = { alive: processAlive, start: createProcessStart(), beat: createLockBeat(lockPath) };
  const lock = createLockFileAt(lockPath);
  const guard = createLockGuard({ lock, stop: stopAsHeld, kbRoot });
  const hold = createHoldStore({ ...signs, lock, guard, show: createStderrStatus(), pid: process.pid, clock: createSystemClock(), kbRoot });
  const held = await hold(command, async (): Promise<Ended> => {
    const refused = await refusedByOldFiles(kbRoot);
    return refused === undefined ? start(options, input, guard.look) : { code: refused };
  });
  if (held.ok) {
    await held.value.after?.(hold);
    return held.value.code;
  }
  printLine(held.error.message);
  return held.error.kind === 'held' ? EXIT_LOCKED : EXIT_STOPPED;
};

// The prune number a run keeps or removes, kept while the run holds the knowledge base.
const keepPrune = async (deps: BuiltDeps, pruning: PreparedPrune, beforeWrite?: BeforeWrite): Promise<void> => {
  if (pruning.settings === undefined) return;
  await beforeWrite?.();
  const kept = await createBunFiles().writeText(pruning.settings.path, pruning.settings.text);
  if (!kept.ok) deps.logger.warn('prune.unkept', { cause: kept.error.kind });
};

// `ask-marcel-office-sync prune`: the request always has a number here, since a prune with none was refused before.
const prune = async (deps: BuiltDeps, options: Options, pruning: PreparedPrune): Promise<number> => {
  if (pruning.request === undefined) return EXIT_BAD_OPTIONS;
  const pruned = await deps.runPrune({ ...pruning.request, keepRunsDays: options.keepRunsDays });
  if (!pruned.ok) printLine(`failed at ${pruned.error.step}: ${pruned.error.message}`);
  return pruneExitCode(pruned);
};

// Takes the parsed options as `run` holds them, so the lines below read as they did before the lock.
const work = async (options: { readonly value: Options }, config: Config, pruning: PreparedPrune, beforeWrite?: BeforeWrite): Promise<Ended> => {
  const deps = buildDeps(config, { ...(beforeWrite !== undefined && { beforeWrite }) });
  await keepPrune(deps, pruning, beforeWrite);
  if (options.value.command === 'prune') return { code: await prune(deps, options.value, pruning) };
  // One thing fetched: the path of its note is the whole answer, alone on stdout for a caller to read.
  if (options.value.command === 'get' && options.value.target !== undefined) {
    const got = await deps.getOne({ target: options.value.target, maxBytes: options.value.maxSizeMb * MB });
    printLine(got.ok ? got.value.path : `failed at ${got.error.step}: ${got.error.message}`);
    // Beside the path and not in it: the file landed, without a part that no later run asks for.
    if (got.ok && got.value.lost !== undefined) printNotice(`warning: not all of the file was read: ${readableReason(got.value.lost)}. Get it again later.`);
    return { code: exitCodeOfGet(got) };
  }
  const input = runInputOf(options.value, pruning.request);
  const summaries = await deps.runSync(input);
  if (!summaries.ok) printLine(stoppedLine(summaries.error));
  return { code: exitCodeOf(summaries), after: async (hold) => deps.tellNew({ input, ran: summaries, hold }) };
};

try {
  process.exit(await run());
} catch (error) {
  printLine(`crashed (unexpected): ${formatError(error)}`);
  process.exit(EXIT_STOPPED);
}
