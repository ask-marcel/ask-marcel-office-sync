import { isNewNotePath } from './new-notes.ts';
import { parseJson } from './utilities/parse-json.ts';

// A file that a source is about to move under the archive, written down before the move, in the list of the new notes. The record of
// the source is saved after it. So after a run that is killed in between, the record names a file that is not there, and the next run
// takes the item as unchanged when it is again as it was. Only this line tells that the tool moved the file, and nobody else.
// `path` and `aside`: from the folder of the knowledge base. `day` and `source`: as in the line of a new note.
export type MovedAside = { readonly path: string; readonly aside: string; readonly day: string; readonly source: string };

export const isAsidePath = (path: string): boolean => path.startsWith('_archive/') && !path.split('/').includes('..');

export const movedAsideLine = ({ path, aside, day, source }: MovedAside): string => `${JSON.stringify({ path, aside, day, source })}\n`;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const moveIn = (line: string): ReadonlyArray<MovedAside> => {
  const parsed = parseJson(line);
  const { path, aside, day, source }: Partial<Record<string, unknown>> = parsed.ok && typeof parsed.value === 'object' ? { ...parsed.value } : {};
  if (typeof path !== 'string' || typeof aside !== 'string' || typeof day !== 'string' || typeof source !== 'string') return [];
  return isNewNotePath(path) && isAsidePath(aside) && DAY.test(day) ? [{ path, aside, day, source }] : [];
};

export const parseMovedAside = (text: string): ReadonlyArray<MovedAside> => text.split('\n').flatMap(moveIn);
