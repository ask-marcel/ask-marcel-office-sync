import { KEPT_MOVES_FILE, parseKeptMoves, serializeKeptMoves } from '../domain/kept-moves.ts';
import type { KeptMove } from '../domain/kept-moves.ts';
import { err, ok } from '../domain/result.ts';
import type { Result } from '../domain/result.ts';
import type { Files, FilesError, RemoveFile } from './ports/files.ts';

export type KeptMoves = {
  // Before the first of these moves. A move that could not be written down must not be made.
  readonly plan: (moves: ReadonlyArray<KeptMove>) => Promise<Result<void, FilesError>>;
  // The files that are in their new place and that no run has named yet.
  readonly made: () => Promise<ReadonlyArray<KeptMove>>;
  // A run has said where all of them are.
  readonly named: () => Promise<void>;
};

export type KeptMovesDeps = { readonly files: Pick<Files, 'readText' | 'writeText' | 'exists'>; readonly remove: RemoveFile; readonly kbRoot: string };

export const createKeptMoves = ({ files, remove, kbRoot }: KeptMovesDeps): KeptMoves => {
  const path = `${kbRoot}/${KEPT_MOVES_FILE}`;
  let held: ReadonlyArray<KeptMove> | undefined;
  const read = async (): Promise<Result<ReadonlyArray<KeptMove>, FilesError>> => {
    if (held !== undefined) return ok(held);
    const text = await files.readText(path);
    if (!text.ok && text.error.kind !== 'not-found') return err(text.error);
    held = text.ok ? parseKeptMoves(text.value) : [];
    return ok(held);
  };
  const isMade = async ({ to }: KeptMove): Promise<boolean> => {
    const there = await files.exists(`${kbRoot}/${to}`);
    return there.ok && there.value;
  };
  const made = async (): Promise<ReadonlyArray<KeptMove>> => {
    const all = await read();
    const answers = await Promise.all((all.ok ? all.value : []).map(async (move) => ((await isMade(move)) ? [move] : [])));
    return answers.flat();
  };
  return {
    made,
    plan: async (moves) => {
      const before = await read();
      if (!before.ok) return before;
      // A place that a stopped run chose and did not fill is free, so this move can go to the same one. It is one entry.
      const places = new Set(moves.map(({ to }) => to));
      const all = [...before.value.filter(({ to }) => !places.has(to)), ...moves];
      const written = await files.writeText(path, serializeKeptMoves(all));
      if (written.ok) held = all;
      return written.ok ? ok(undefined) : written;
    },
    // One that does not delete is named again by the next run.
    named: async () => {
      const before = await read();
      if (!before.ok || before.value.length === 0) return;
      const gone = await remove(path);
      if (gone.ok) held = [];
    },
  };
};
