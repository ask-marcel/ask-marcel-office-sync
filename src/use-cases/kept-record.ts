import { LAST_UPDATE_FILE, withKeptNotes } from '../domain/last-update.ts';
import { changedNotesOf } from '../domain/mended-notes.ts';
import type { Files } from './ports/files.ts';
import type { Logger } from './ports/logger.ts';

export type KeptRecordDeps = { readonly files: Pick<Files, 'readText' | 'writeText'>; readonly logger: Pick<Logger, 'warn'>; readonly kbRoot: string };

// Writes where a prune by itself moved the changed files, for a program that reads it later. Whether nothing of it is owed.
export type KeepRecord = (kept: ReadonlyArray<string>, startedAt: string) => Promise<boolean>;

export const createKeptRecord =
  ({ files, logger, kbRoot }: KeptRecordDeps): KeepRecord =>
  async (kept, startedAt) => {
    const notes = changedNotesOf(kbRoot, kept);
    if (notes === undefined) return true;
    const path = `${kbRoot}/${LAST_UPDATE_FILE}`;
    const held = await files.readText(path);
    const text = held.ok ? held.value : '';
    // A record that is there and does not read keeps its other fields: it is not written over.
    const isUnread = !held.ok && held.error.kind !== 'not-found';
    const written = isUnread ? held : await files.writeText(path, withKeptNotes(text, { ...notes, run: startedAt }));
    if (!written.ok) logger.warn('lastUpdate.unkept', { cause: written.error.kind });
    return written.ok;
  };
