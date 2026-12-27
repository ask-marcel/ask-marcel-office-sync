import { extensionOf } from './conversion-plan.ts';
import { withoutFrontMatter } from './front-matter.ts';

// The row of dashes below the names of the columns says nothing.
const isRow = (line: string): boolean => line.startsWith('| ') && !/^\|(?: --- \|)+$/.test(line);

// A `;` with a space behind it is one of a sentence.
const SEPARATORS = [/;(?! )/, /\t/];

// Up to version 0.4.0 a CSV was always cut at the commas. In many countries Excel writes a `;` between the cells, and a comma in a
// number: there `North;1,50` became the cells `North;1` and `50`. So the note of such a file has a `;`, or a tab, in the
// cells of most rows. A file with commas can have that too, in its texts, and then a second read gives the same note.
export const hasCutCells = (file: string, note: string): boolean => extensionOf(file) === 'csv' && isCut(withoutFrontMatter(note));

const isCut = (table: string): boolean => {
  const rows = table.split('\n').filter(isRow);
  return rows[0]?.startsWith('| sep=') === true || (rows.length > 0 && SEPARATORS.some((separator) => rows.filter((row) => separator.test(row)).length * 2 >= rows.length));
};

// The words and the numbers of a text with a table, with nothing that says where a cell ends. In the card of a zip the whole
// table is on one line.
const wordsOf = (text: string): string => text.replace(/\| sep=[^|\n]*\|/, '|').replaceAll(/ --- (?=\|)|[\s|;,"\\]/g, '');

// Whether the new text is the old one with the cells of its table in other places, so that nobody wrote a word in the old one.
export const isCutAnew = (old: string, next: string): boolean => old.includes('| --- |') && wordsOf(old) === wordsOf(next);
