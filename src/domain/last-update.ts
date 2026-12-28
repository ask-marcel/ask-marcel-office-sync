import type { ChangedNotes } from './mended-notes.ts';
import { parseJson } from './utilities/parse-json.ts';

// When the last update that finished started, kept beside the knowledge base so that an update asked
// with a max age can do nothing when one ran a short time ago. Anything that is not a time reads as no
// record: the worst a bad record can cost is one update too many.
// `at` is the start of the last full update, the only time `--max-age` reads. `last_run` is the start
// of the last run that finished, full or named, so a named run never passes for a full update.
// `problems` is there only when that full update could not write all of its problem file, for a program
// that reads the file: an item it does not find there is no proof that all came.
// `changed_notes` is of the last run, as `last_run` is: the notes that it copied because somebody may have
// written in them, also those that a repair wrote again. Absent when there was none.
// `kept_notes`: the old notes and files that a prune moved to `_archive/kept/` and did not delete. It stays until another prune
// moves some, so a program that reads the file later still finds it. `run` is the start of the run that moved them, by which a
// reader knows what it has seen. Absent, that is the run in `last_run`.
// JSON.stringify leaves out a field whose value is undefined.
export const LAST_UPDATE_FILE = '.last-update.json';

const UNWRITTEN = 'unwritten';

export type KeptNotes = ChangedNotes & { readonly run?: string };

export type LastUpdate = { readonly at?: string; readonly unwritten?: boolean; readonly kept?: KeptNotes };

export type RunNotes = { readonly changed: ChangedNotes | undefined; readonly kept: KeptNotes | undefined };

export const serializeLastUpdate = (at: string | undefined, lastRun?: string, unwritten = false, notes?: RunNotes): string =>
  `${JSON.stringify({ at, last_run: lastRun, problems: unwritten ? UNWRITTEN : undefined, changed_notes: notes?.changed, kept_notes: notes?.kept }, undefined, 2)}\n`;

type Fields = Readonly<Partial<Record<string, unknown>>>;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

const fieldsOf = (text: string): Fields => {
  const raw = parseJson(text);
  return raw.ok && isFields(raw.value) ? raw.value : {};
};

const fieldOf = (text: string, key: 'at' | 'problems'): unknown => fieldsOf(text)[key];

// The field that a later run hands on, with the run that it is of. One in another form says nothing.
export const heldKeptNotes = (text: string): KeptNotes | undefined => {
  const { kept_notes: kept, last_run: lastRun } = fieldsOf(text);
  if (!isFields(kept)) return undefined;
  const { count, folders, run = lastRun } = kept;
  const isWhole = typeof count === 'number' && Array.isArray(folders) && folders.every((folder) => typeof folder === 'string') && typeof run === 'string';
  return isWhole ? { count, folders, run } : undefined;
};

// The record after a prune by itself, which is no run of the sources: every other field stays as it is.
export const withKeptNotes = (text: string, kept: KeptNotes): string => `${JSON.stringify({ ...fieldsOf(text), kept_notes: kept }, undefined, 2)}\n`;

export const parseLastUpdate = (text: string): string | undefined => {
  const at = fieldOf(text, 'at');
  return typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : undefined;
};

export const lacksProblems = (text: string): boolean => fieldOf(text, 'problems') === UNWRITTEN;
