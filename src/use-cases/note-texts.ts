import { DOUBTED, NOTE_TEXTS_FILE, contentCode, hasGap, parseNoteTexts, parseToldTexts, placeOfNote, serializeNoteTexts } from '../domain/note-texts.ts';
import type { Content, NotePlace } from '../domain/note-texts.ts';
import type { Files } from './ports/files.ts';
import type { Logger } from './ports/logger.ts';

// A run that writes thousands of notes saves its records so often and no more. One that is killed loses the last of them,
// which costs a spare copy of each of these notes when it changes.
const REST_MS = 10_000;

// Whether what a note or another file holds is the last that this tool wrote there, something else, or of which no record tells.
export type Whose = 'own' | 'changed' | 'unknown';

export type NoteTexts = {
  readonly whose: (path: string, held: Content) => Promise<Whose>;
  // Whether the record for this note can be trusted to name each note that it ever named: the disk gave it, and it was never damaged.
  readonly isRead: (path: string) => Promise<boolean>;
  // Only for a text of this tool that holds no word of a person: such a note is written over with no copy.
  readonly wrote: (path: string, written: Content) => Promise<void>;
  // The text goes with the note. One that goes to the archive can come back when the write after it is refused.
  readonly moved: (from: string, to: string) => Promise<void>;
  readonly removed: (path: string) => Promise<void>;
  // `copy` holds the note as it is now, under the archive. Its record says the last text of this tool, so a copy with another one
  // holds the words of a person.
  readonly copied: (path: string, copy: string) => Promise<void>;
  // Whether a run that ended named the copy of this text already.
  readonly isTold: (path: string, held: Content) => Promise<boolean>;
  // The disk did not let this text go, and this run has named its copy. It counts from `settleTold` on: a run that does not
  // come to its end told nobody.
  readonly tell: (path: string, held: Content) => void;
  // `earlier`: the notes of the copies that earlier runs made and this one named, with the code of the text that each still has.
  readonly settleTold: (earlier?: ReadonlyArray<{ readonly note: string; readonly code: string }>) => Promise<void>;
  // Saves what is new, at the end of a source or of a run.
  readonly save: () => Promise<void>;
};

export type NoteTextsDeps = {
  readonly files: Pick<Files, 'readText' | 'writeText'>;
  readonly kbRoot: string;
  // Whether the record in the folder of the knowledge base names the copies under the archive too, by their path from there.
  readonly withArchive?: boolean;
  readonly logger: Pick<Logger, 'warn'>;
  readonly now: () => number;
};

type Held = {
  readonly path: string;
  readonly texts: Map<string, string>;
  readonly told: Map<string, string>;
  // Notes that are not there any more. They leave the record at the end of the source.
  readonly gone: Set<string>;
  // The disk did not give the record. It is not written over in this run: the next one can read it again.
  readonly isRefused: boolean;
  readonly isGap: boolean;
  isNew: boolean;
  savedAt: number;
};

const ARCHIVE = '_archive';

// No record lies in the archive itself: the one of the knowledge base names its copies.
const placeIn = (path: string): NotePlace => {
  const place = placeOfNote(path);
  return place.folder === ARCHIVE ? { folder: '', note: `${ARCHIVE}/${place.note}` } : place;
};

export const createNoteTexts = ({ files, kbRoot, withArchive = false, logger, now }: NoteTextsDeps): NoteTexts => {
  const records = new Map<string, Promise<Held>>();
  const telling = new Map<string, string>();
  const read = async (folder: string): Promise<Held> => {
    const path = [kbRoot, ...(folder === '' ? [] : [folder]), NOTE_TEXTS_FILE].join('/');
    const text = await files.readText(path);
    const isRefused = !text.ok && text.error.kind !== 'not-found';
    if (isRefused) logger.warn('note-texts.unread', { path });
    return {
      path,
      texts: new Map(text.ok ? parseNoteTexts(text.value) : []),
      told: new Map(text.ok ? parseToldTexts(text.value) : []),
      gone: new Set(),
      isRefused,
      isGap: text.ok && hasGap(text.value),
      isNew: false,
      savedAt: now(),
    };
  };
  const at = async (path: string): Promise<{ readonly record: Held; readonly note: string }> => {
    const { folder, note } = placeIn(path.slice(kbRoot.length + 1));
    const record = records.get(folder) ?? read(folder);
    records.set(folder, record);
    return { record: await record, note };
  };
  // The folder of a renamed source is empty, and a record of nothing must not make it anew.
  const isNeedless = async ({ path, texts, told }: Held): Promise<boolean> => {
    if (texts.size + told.size > 0) return false;
    const there = await files.readText(path);
    return !there.ok && there.error.kind === 'not-found';
  };
  const saveOne = async (record: Held): Promise<void> => {
    if (!record.isNew || record.isRefused || (await isNeedless(record))) return;
    record.isNew = false;
    record.savedAt = now();
    const written = await files.writeText(record.path, serializeNoteTexts(record.texts, record.told, record.isGap));
    if (written.ok) return;
    record.isNew = true;
    logger.warn('note-texts.unsaved', {
      path: record.path,
      cause: written.error.kind,
    });
  };
  const put = async (path: string, written: string): Promise<void> => {
    const { record, note } = await at(path);
    record.gone.delete(note);
    telling.delete(path);
    if (record.told.delete(note)) record.isNew = true;
    if (record.texts.get(note) !== written) {
      record.texts.set(note, written);
      record.isNew = true;
    }
    if (now() - record.savedAt >= REST_MS) await saveOne(record);
  };
  const isAside = (path: string): boolean => path.startsWith(`${kbRoot}/${ARCHIVE}/`);
  const isKept = (path: string): boolean => path.startsWith(`${kbRoot}/`) && (withArchive || !isAside(path));
  const isTrusted = (record: Held): boolean => !record.isRefused && !record.isGap;
  // What the record of a note says of a copy of it. A note that a damaged record does not name goes on as doubted.
  const codeFor = ({ record, note }: { readonly record: Held; readonly note: string }): string | undefined => record.texts.get(note) ?? (isTrusted(record) ? undefined : DOUBTED);
  const removed = async (path: string): Promise<void> => {
    if (!isKept(path)) return;
    const { record, note } = await at(path);
    if (record.texts.has(note) || record.told.has(note)) record.gone.add(note);
  };
  return {
    whose: async (path, held) => {
      const { record, note } = await at(path);
      const last = record.texts.get(note);
      if (last === undefined) return 'unknown';
      return last === contentCode(held) ? 'own' : 'changed';
    },
    isRead: async (path) => isTrusted((await at(path)).record),
    wrote: async (path, written) => put(path, contentCode(written)),
    moved: async (from, to) => {
      const before = isKept(from) ? await at(from) : undefined;
      const own = before && (isAside(to) ? codeFor(before) : before.record.texts.get(before.note));
      await removed(from);
      if (!isKept(to)) return;
      if (own !== undefined) return put(to, own);
      const after = await at(to);
      after.record.gone.delete(after.note);
    },
    removed,
    copied: async (path, copy) => {
      if (!isKept(copy)) return;
      const last = codeFor(await at(path));
      if (last !== undefined) await put(copy, last);
    },
    isTold: async (path, held) => {
      const { record, note } = await at(path);
      return record.told.get(note) === contentCode(held);
    },
    tell: (path, held) => {
      if (isKept(path) && !isAside(path)) telling.set(path, contentCode(held));
    },
    settleTold: async (earlier = []) => {
      for (const [path, code] of [...earlier.map((one) => [one.note, one.code] as const), ...telling]) {
        const { record, note } = await at(path);
        record.isNew ||= record.told.get(note) !== code;
        record.told.set(note, code);
      }
      telling.clear();
    },
    save: async () => {
      for (const one of records.values()) {
        const record = await one;
        for (const note of record.gone) for (const hashes of [record.texts, record.told]) if (hashes.delete(note)) record.isNew = true;
        record.gone.clear();
        await saveOne(record);
      }
    },
  };
};
