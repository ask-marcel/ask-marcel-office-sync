import { contentHash, textHash } from './content-hash.ts';
import { CATEGORY_FOLDER } from './kb-category.ts';
import { withLineFeeds } from './steady-write.ts';
import { parseJson } from './utilities/parse-json.ts';

// The last text that this tool wrote into each note, by its hash, and the last bytes of each other file. A note on the disk
// with another text can hold the words of a person, and such a file their changes. Only what is of this tool ever comes in
// here, so a record that is old costs a spare copy, never the words.
export const NOTE_TEXTS_FILE = '.note-texts.json';

const VERSION = 1;

// Half of a hash is enough to tell two texts of one note apart, and thousands of notes have one.
const HASH_LENGTH = 32;

// The line ends do not count: a backup or git can change them, and nobody wrote then.
export const noteTextHash = (text: string): string => textHash(withLineFeeds(text)).slice(0, HASH_LENGTH);

// What is on the disk, or goes there: the text of a note, or the bytes of a file that is none.
export type Content = string | Uint8Array;

export const contentCode = (content: Content): string => (typeof content === 'string' ? noteTextHash(content) : contentHash(content).slice(0, HASH_LENGTH));

const HOLDS_SOURCES: ReadonlySet<string> = new Set(Object.values(CATEGORY_FOLDER));

export type NotePlace = { readonly folder: string; readonly note: string };

// The folder whose record names a note, and the note in it. Both start at the folder of the knowledge base, and `folder` is
// empty for a note that is not in a source. A disk can give a name back in another Unicode form.
export const placeOfNote = (path: string): NotePlace => {
  const segments = path.normalize('NFC').split('/');
  const depth = Math.min(HOLDS_SOURCES.has(segments[0] ?? '') ? 2 : 1, segments.length - 1);
  return { folder: segments.slice(0, depth).join('/'), note: segments.slice(depth).join('/') };
};

// `told`: the texts of notes that the disk did not let go. A copy of each is there, and a run that ended named it, so no later
// run names the same text again.
export const serializeNoteTexts = (texts: ReadonlyMap<string, string>, told: ReadonlyMap<string, string> = new Map(), isGap = false): string =>
  `${JSON.stringify({ version: VERSION, texts: Object.fromEntries(texts), told: told.size === 0 ? undefined : Object.fromEntries(told), gap: isGap ? true : undefined })}\n`;

// Whether notes are missing from this record since an earlier one was damaged. `gap` keeps that when the record is written anew:
// one of these notes can have been known as changed, so it is not as one that no record ever named.
export const hasGap = (raw: string): boolean => {
  const parsed = parseJson(raw);
  if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) return true;
  const record: Partial<Record<string, unknown>> = { ...parsed.value };
  return record['gap'] === true || record['version'] !== VERSION || typeof record['texts'] !== 'object' || record['texts'] === null;
};

// The code of a copy whose note stood in a damaged record. It is the code of no text, so the copy counts as changed.
export const DOUBTED = 'doubted';

// What a record says, or nothing when it is damaged or of a version that is not known.
const hashesAt = (raw: string, key: 'texts' | 'told'): ReadonlyMap<string, string> => {
  const parsed = parseJson(raw);
  if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) return new Map();
  const record: Partial<Record<string, unknown>> = { ...parsed.value };
  const hashes = record[key];
  if (record['version'] !== VERSION || typeof hashes !== 'object' || hashes === null) return new Map();
  return new Map(Object.entries(hashes).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
};

export const parseNoteTexts = (raw: string): ReadonlyMap<string, string> => hashesAt(raw, 'texts');

export const parseToldTexts = (raw: string): ReadonlyMap<string, string> => hashesAt(raw, 'told');
