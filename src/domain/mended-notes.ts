// The files an older version copied without a part of their text, and that have it now, told one time.
export const mendedRemark = (count: number, source: string): string | undefined => {
  if (count === 0) return undefined;
  return count === 1
    ? `1 file of ${source}, copied before, lacked a part of its text or could not be read well. It was read again.`
    : `${count} files of ${source}, copied before, lacked a part of their text or could not be read well. They were read again.`;
};

// The tables that stay as an earlier version cut them, told one time. Each is tried again as any file that could not be read.
export const cutCellsRemark = (paths: ReadonlyArray<string>, source: string): string | undefined => {
  if (paths.length === 0) return undefined;
  const told = paths.join(', ');
  return paths.length === 1
    ? `1 CSV file of ${source}, copied before, could not be read again. The columns and the numbers in its note can be wrong: ${told}`
    : `${paths.length} CSV files of ${source}, copied before, could not be read again. The columns and the numbers in their notes can be wrong: ${told}`;
};

// `carriedMended` is true when the mails that a zip or a saved mail of a source carried were looked through one time,
// and `cutAsked` when the files whose card lacks a part were asked for again. `cellsAsked` is true when tables cut at the wrong places
// were found and asked for again. Absent from a state of an older version.
// Additive, so the version of a state stays.
export type CarriedMark = {
  readonly carriedMended?: boolean;
  readonly cutAsked?: boolean;
  readonly cellsAsked?: boolean;
};

export const CARRIED_MENDED: CarriedMark = { carriedMended: true };

export const CUT_ASKED: CarriedMark = { cutAsked: true };

export const CELLS_ASKED: CarriedMark = { cellsAsked: true };

// A source that this version copies from its start has nothing that an older version left.
export const NOTHING_TO_MEND: CarriedMark = { ...CARRIED_MENDED, ...CUT_ASKED };

export const carriedMarkOf = (raw: Readonly<Record<string, unknown>>): CarriedMark => ({
  ...(raw['carriedMended'] === true ? CARRIED_MENDED : {}),
  ...(raw['cutAsked'] === true ? CUT_ASKED : {}),
  ...(raw['cellsAsked'] === true ? CELLS_ASKED : {}),
});

// The day folders of the archive that hold these copies.
const dayFoldersOf = (kbRoot: string, copies: ReadonlyArray<string>): ReadonlyArray<string> => [
  ...new Set(
    copies.map((copy) =>
      copy
        .slice(kbRoot.length + 1)
        .split('/')
        .slice(0, 2)
        .join('/')
    )
  ),
];

const foldersOf = (kbRoot: string, copies: ReadonlyArray<string>): string =>
  dayFoldersOf(kbRoot, copies)
    .map((folder) => `${folder}/`)
    .join(', ');

// The notes of `changedLine` and of `putAsideLine`, for a program: how many, and the folders under the archive that hold the copies.
export type ChangedNotes = { readonly count: number; readonly folders: ReadonlyArray<string> };

export const changedNotesOf = (kbRoot: string, copies: ReadonlyArray<string>): ChangedNotes | undefined =>
  copies.length === 0 ? undefined : { count: copies.length, folders: dayFoldersOf(kbRoot, copies) };

// `copies` are the paths under the archive. A repair copies an old note also when its source changed or the disk refused one of
// its files, and then nobody wrote in it, so this does not say that somebody did.
export const putAsideLine = (kbRoot: string, copies: ReadonlyArray<string>): string | undefined => {
  if (copies.length === 0) return undefined;
  const folders = foldersOf(kbRoot, copies);
  return copies.length === 1
    ? `1 note was written again, and somebody may have written in the old one. A copy of it, as it was, is in ${folders}.`
    : `${copies.length} notes were written again, and somebody may have written in the old ones. A copy of each, as it was, is in ${folders}.`;
};

// The copies that an ordinary write made first. The tool knows only that a text is not the one that it wrote last, or that
// it has no record of that one, so it never says that somebody wrote.
export const changedLine = (kbRoot: string, copies: ReadonlyArray<string>): string | undefined => {
  if (copies.length === 0) return undefined;
  const folders = foldersOf(kbRoot, copies);
  return copies.length === 1
    ? `1 note was not as the last run had recorded it, so somebody may have written in it. A copy of it, as it was, is in ${folders}.`
    : `${copies.length} notes were not as the last run had recorded them, so somebody may have written in them. A copy of each, as it was, is in ${folders}.`;
};

// The same for a file that is no note, for example a Word file or a table that somebody changed in the copy.
export const changedFilesLine = (kbRoot: string, copies: ReadonlyArray<string>): string | undefined => {
  if (copies.length === 0) return undefined;
  const folders = foldersOf(kbRoot, copies);
  return copies.length === 1
    ? `1 file that is not a note was not as the last run had recorded it, so somebody may have changed it. A copy of it, as it was, is in ${folders}.`
    : `${copies.length} files that are not notes were not as the last run had recorded them, so somebody may have changed them. A copy of each, as it was, is in ${folders}.`;
};

export const unknownFilesLine = (kbRoot: string, copies: ReadonlyArray<string>): string | undefined => {
  if (copies.length === 0) return undefined;
  const folders = foldersOf(kbRoot, copies);
  const copied = copies.length === 1 ? `1 file that is not a note was copied to ${folders}` : `${copies.length} files that are not notes were copied to ${folders}`;
  return `${copied} before a new version took its place, since no record says whether somebody had changed it. This is normal after the update from an older version.`;
};

export const unknownLine = (kbRoot: string, copies: ReadonlyArray<string>): string | undefined => {
  if (copies.length === 0) return undefined;
  const folders = foldersOf(kbRoot, copies);
  const copied = copies.length === 1 ? `1 note was copied to ${folders}` : `${copies.length} notes were copied to ${folders}`;
  return `${copied} before a new text took its place, since no record says whether somebody had written there. This is normal after the update from an older version.`;
};
