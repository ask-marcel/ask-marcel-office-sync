import { compareText } from './utilities/compare-text.ts';

// The folder under `_archive/` with the notes that a prune took out of the copy and did not delete, since somebody wrote in
// them. Its name is no day, so no prune looks at it.
export const KEPT_FOLDER = 'kept';

export const ARCHIVE_FOLDER = '_archive';

// A page for the person who finds the folder.
export const KEPT_PAGE = '_about.md';

// Enough for a note that came back and was written in again many times over; past it, the move is refused.
const MOST_FOLDERS = 100;

const KEPT = /^kept(?:-\d+)?$/;

const DAY = /^(\d{4}-\d{2}-\d{2})(?:-(\d+))?$/;

// `kept`, then `kept-2`, `kept-3`.
export const keptFolders = (): ReadonlyArray<string> => Array.from({ length: MOST_FOLDERS }, (_, at) => (at === 0 ? KEPT_FOLDER : `${KEPT_FOLDER}-${at + 1}`));

export type ArchivePlace = { readonly folder: string; readonly path: string };

// The day folder of a copy, and the path that it had in the knowledge base. None for a file that is not in a day folder.
export const archivePlaceOf = (path: string): ArchivePlace | undefined => {
  const [archive, folder = '', ...rest] = path.split('/');
  return archive === '_archive' && DAY.test(folder) && rest.length > 0 ? { folder, path: rest.join('/') } : undefined;
};

export const isInKept = (path: string): boolean => {
  const [archive, folder = ''] = path.split('/');
  return archive === ARCHIVE_FOLDER && KEPT.test(folder);
};

const newer = (folder: string, than: string): boolean => {
  const [, day = '', count = '1'] = DAY.exec(folder) ?? [];
  const [, otherDay = '', otherCount = '1'] = DAY.exec(than) ?? [];
  return compareText(day, otherDay) > 0 || (day === otherDay && Number(count) > Number(otherCount));
};

// Where the text of a copy in this day folder can stand too, from the folder of the knowledge base: at the place of the note,
// with the notes that a prune kept, and in each later day folder.
export const newerPlaces = (folder: string, folders: ReadonlyArray<string>): ReadonlyArray<string> => [
  '',
  ...folders.filter((name) => KEPT.test(name) || newer(name, folder)).map((name) => `_archive/${name}/`),
];

export const keptPage = (): string =>
  [
    '# Old notes with your own words',
    '',
    'The clean-up takes old notes out of the copy. The ones here were changed by hand, for example with your own words, so they were',
    'moved here as they were and not deleted. The path of each one is the one that it had in the copy.',
    '',
    'The files that belonged to such a note and that nobody had changed were deleted, so a link to one of them leads nowhere. The',
    'original is still in Microsoft 365, unless it was deleted there.',
    '',
    'No clean-up looks at this folder again. You can move or delete what is here.',
    '',
  ].join('\n');
