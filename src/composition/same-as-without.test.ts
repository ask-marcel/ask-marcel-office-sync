import { describe, expect, it } from 'bun:test';
import { err, ok } from '../domain/result.ts';
import { ASKED, LIST, emptyDisk, linesOf, notesIn, runOn } from '../test-helpers/left-notes-world.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { historyOf, readersOf } from '../test-helpers/random-items.ts';
import type { Item } from '../test-helpers/random-items.ts';
import type { Files } from '../use-cases/ports/files.ts';

// Many runs in one test: a busy computer takes longer for them than the 5 seconds that a test has.
const LONG = 60_000;

// The list of new notes is there for runs that were stopped. In a history with no stop, a tool that never has the list must leave the
// same folder, byte by byte, and say the same.

// A disk on which that list is always empty, which is the tool with no such list.
const withNoList = (disk: FilesFake): Files => ({
  ...disk,
  readText: async (path) => (path === LIST ? err({ kind: 'not-found', path, message: 'no such file' }) : disk.readText(path)),
  writeText: async (path, text) => (path === LIST ? ok(undefined) : disk.writeText(path, text)),
});

const allOn = (disk: FilesFake): Readonly<Record<string, string>> =>
  Object.fromEntries([
    ...[...disk.written].filter(([path]) => path !== LIST),
    ...[...disk.binary].map(([path, bytes]) => [`${path} (bytes)`, new TextDecoder().decode(bytes)] as const),
  ]);

// How long a source took is never the same two times.
const SECONDS = /^seconds:.*$/gm;

const dayOf = (step: number): string => `2026-09-${10 + step}`;

type Told = { readonly folder: Readonly<Record<string, string>>; readonly shown: string; readonly lines: ReadonlyArray<string> };

const play = async (kind: string, history: ReadonlyArray<ReadonlyArray<Item>>, isWith: boolean): Promise<ReadonlyArray<Told>> => {
  const disk = emptyDisk();
  const told: Told[] = [];
  for (const [step, items] of history.entries()) {
    const readers = readersOf(items, history[step - 1] ?? []);
    const { outcome, shown } = await runOn(disk, { day: dayOf(step), readers }, ASKED[kind], isWith ? disk : withNoList(disk));
    // A run that found no source, or wrote nothing, would leave the same nothing on both sides.
    expect({ kind, step, isDone: outcome.ok, hasNotes: notesIn(disk).length > 0 }).toEqual({ kind, step, isDone: true, hasNotes: true });
    told.push({ folder: allOn(disk), shown: shown.replaceAll(SECONDS, ''), lines: linesOf(disk) });
  }
  return told;
};

const SEEDS = Array.from({ length: 6 }, (_, at) => at + 1);

describe('a history with no stop', () => {
  for (const kind of Object.keys(ASKED)) {
    it(
      `leaves the same folder as with no list of new notes: ${kind}`,
      async () => {
        for (const seed of SEEDS) {
          const history = historyOf(seed, 7);
          const [got, wanted] = [await play(kind, history, true), await play(kind, history, false)];
          expect({ seed, runs: got.map(({ folder, shown }) => ({ folder, shown })) }).toEqual({ seed, runs: wanted.map(({ folder, shown }) => ({ folder, shown })) });
          expect({ seed, lines: got.flatMap(({ lines }) => lines) }).toEqual({ seed, lines: [] });
        }
      },
      LONG
    );
  }
});
