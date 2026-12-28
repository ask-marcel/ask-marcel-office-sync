import { CALENDAR_NAME } from './calendar-state.ts';
import { CHATS_FOLDER } from './chat-state.ts';
import { isDrawnPage } from './drawn-pages.ts';
import { CATEGORY_FOLDER } from './kb-category.ts';
import { MAILBOX_NAME } from './mail-state.ts';
import { placeOfNote } from './note-texts.ts';
import { PEOPLE_NAME } from './people-state.ts';
import { parseJson } from './utilities/parse-json.ts';

// The notes that a run is about to make, one line for each, written down before the note is there. The record of a source is saved
// after its notes, so a run that is killed in between leaves notes that no record names. When such an item is deleted or gets another
// place before the next run, only this list tells that the tool made its old note, and with which text.
export const NEW_NOTES_FILE = '.new-notes.jsonl';

// `path`: from the folder of the knowledge base. `code`: that of the text or of the bytes. `day`: the one of the write, in UTC.
// `source`: the kind and the id, since a source can have another name, and so another folder, when the next run reads it.
export type NewNote = { readonly path: string; readonly code: string; readonly day: string; readonly source: string };

// A library of a site, a Loop workspace or a OneDrive saves its list of work first, so each of its files comes to its place again.
const { group, todo, team, notebook, lists, plan } = CATEGORY_FOLDER;
const WATCHED: ReadonlySet<string> = new Set([MAILBOX_NAME, CALENDAR_NAME, CHATS_FOLDER, PEOPLE_NAME, group, todo, team, notebook, lists, plan]);

// Whether a file is one of an item, in a source that can leave it behind. Records, pages that the tool draws and anything
// that is no plain path into a source are not.
export const isNewNotePath = (path: string): boolean => {
  const segments = path.split('/');
  const last = segments.at(-1) ?? '';
  const isPlain = segments.length > 1 && !segments.some((segment) => segment === '' || segment === '.' || segment === '..');
  return isPlain && WATCHED.has(segments[0] ?? '') && !/^[_.]/.test(last) && !segments.includes('_meta') && !isDrawnPage(path);
};

export const newNoteLine = ({ path, code, day, source }: NewNote): string => `${JSON.stringify({ path, code, day, source })}\n`;

const CODE = /^[0-9a-f]{32}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const noteIn = (line: string): ReadonlyArray<NewNote> => {
  const parsed = parseJson(line);
  const { path, code, day, source }: Partial<Record<string, unknown>> = parsed.ok && typeof parsed.value === 'object' ? { ...parsed.value } : {};
  if (typeof path !== 'string' || typeof code !== 'string' || typeof day !== 'string' || typeof source !== 'string') return [];
  return isNewNotePath(path) && CODE.test(code) && DAY.test(day) ? [{ path, code, day, source }] : [];
};

// Each line by itself: one that is cut or damaged says nothing, and its note stays where it is.
export const parseNewNotes = (text: string): ReadonlyArray<NewNote> => text.split('\n').flatMap(noteIn);

// So long a line waits for its source to be read completely. After that the note stays for good, since its source is not in the
// copy any more, or cannot be read.
const MOST_DAYS = 60;
const DAY_MS = 86_400_000;

export const isWaitingStill = ({ day }: Pick<NewNote, 'day'>, today: string): boolean => Math.abs(Date.parse(today) - Date.parse(day)) <= MOST_DAYS * DAY_MS;

// A disk can give a name back with other capitals or in another Unicode form.
export const asCompared = (path: string): string => path.normalize('NFC').toLowerCase();

// The name as it is written. A disk can hold two files whose names differ only in their capitals.
export const asSpelled = (path: string): string => path.normalize('NFC');

const TEXT = /"(?:[^"\\]|\\.)*"/g;

// Every text of a record that can be the name of a file: from the folder of the knowledge base, or from that of the source.
export const namesInRecord = (record: string, kbRoot: string, folder: string, form = asCompared): ReadonlySet<string> => {
  const names = new Set<string>();
  for (const [quoted] of record.matchAll(TEXT)) {
    const said = parseJson(quoted);
    if (!said.ok || typeof said.value !== 'string') continue;
    names.add(form(said.value.startsWith(`${kbRoot}/`) ? said.value.slice(kbRoot.length + 1) : `${folder}/${said.value}`));
  }
  return names;
};

export const sourceFolderOf = (path: string): string => placeOfNote(path).folder;

// A file beside a note is in a folder of the item whose name starts with `_`: the note is in the same folder as that, or has its name.
const BESIDE = /^(.*?)\/_[^/]*\//;

// Whether a file belongs to one of these notes. Compared as `asCompared` gives them.
export const isBesideOneOf = (path: string, notes: Iterable<string>): boolean => {
  const item = BESIDE.exec(asCompared(path))?.[1];
  if (item === undefined) return false;
  for (const note of notes) if (note === `${item}.md` || (note.endsWith('.md') && note.startsWith(`${item}/`))) return true;
  return false;
};

const SHOWN = 5;

const named = (kbRoot: string, paths: ReadonlyArray<string>): string => {
  const shown = paths.slice(0, SHOWN).map((path) => `${kbRoot}/${path}`);
  return paths.length > SHOWN ? `${shown.join(', ')} and ${paths.length - SHOWN} more` : shown.join(', ');
};

// `back`: files that a stopped run had moved under the archive, and that are in their place again.
export type LeftNotes = { readonly moved: ReadonlyArray<string>; readonly stayed: ReadonlyArray<string>; readonly back: ReadonlyArray<string> };

const countOf = ({ length }: ReadonlyArray<string>): string => (length === 1 ? '1 file' : `${length} files`);

const leftBy = (paths: ReadonlyArray<string>): string => `A run that was stopped, or a note that the disk refused, had left ${countOf(paths)} that no item has any more`;

// What a run says of the notes that a stopped run left behind. Nothing of them is news of the source.
export const leftNotesLine = (kbRoot: string, { moved, stayed, back }: LeftNotes): string | undefined => {
  const lines: string[] = [];
  if (moved.length > 0) lines.push(`${leftBy(moved)}. Moved to ${kbRoot}/_archive/: ${named(kbRoot, moved)}.`);
  if (stayed.length > 0) lines.push(`${leftBy(stayed)}, and somebody may have written there. Still in place: ${named(kbRoot, stayed)}.`);
  if (back.length > 0) lines.push(`A stopped run had moved ${countOf(back)} to ${kbRoot}/_archive/ that its source still has. Back in place: ${named(kbRoot, back)}.`);
  return lines.length === 0 ? undefined : lines.join(' ');
};
