import { cardsOf, fileOf, isRepaired, isSavedMail, lacksPart, showsLoss } from '../domain/cut-files.ts';
import { hasCutCells } from '../domain/cut-cells.ts';
import { extensionOf } from '../domain/conversion-plan.ts';
import type { HeldFiles } from '../domain/cut-files.ts';
import { peekAt } from './peek-at.ts';
import type { Files } from './ports/files.ts';

type Reading = Pick<Files, 'readText'>;

// The cards to ask for again, each with the text it has: none for one that the disk did not give.
export type CutCards = ReadonlyMap<string, string | undefined>;

// The cards that lack a part of their file, by what version 0.3.0 left in them. It reads the disk and makes no call.
// A card that the disk does not give now counts as one, since nobody can tell.
export const findCutCards = async (files: Reading, held: ReadonlyArray<string>): Promise<CutCards> => {
  const all = new Set(held);
  return cardsWith(files, cardsOf(held), (card, text) => lacksPart(card, text, all));
};

// The cards of tables that an earlier version cut at the wrong places.
export const findCellCards = async (files: Reading, held: ReadonlyArray<string>): Promise<CutCards> => {
  const tables = cardsOf(held).filter((card) => extensionOf(fileOf(card)) === 'csv');
  return cardsWith(files, tables, (card, text) => hasCutCells(fileOf(card), text));
};

export const isCutTable = (card: string, text: string | undefined): boolean => extensionOf(fileOf(card)) === 'csv' && (text === undefined || hasCutCells(fileOf(card), text));

// Of these tables, those whose note is still cut at the wrong places.
export const stillCut = async (files: Reading, cards: ReadonlyArray<string>): Promise<ReadonlyArray<string>> => [...(await findCellCards(files, cards)).keys()];

const cardsWith = async (files: Reading, cards: ReadonlyArray<string>, isCut: (card: string, text: string) => boolean): Promise<CutCards> => {
  const cut = new Map<string, string | undefined>();
  for (const card of cards) {
    const text = await peekAt(files, card);
    if (text.ok && isCut(card, text.value)) cut.set(card, text.value);
    if (!text.ok && text.error.kind !== 'not-found') cut.set(card, undefined);
  }
  return cut;
};

// How many of these cards are better now. One that the disk did not give before is not told as one: it was maybe whole.
export const countRepairedCards = async (files: Reading, cards: CutCards, held: HeldFiles): Promise<number> => {
  let repaired = 0;
  for (const [card, before] of cards) {
    if (before === undefined) continue;
    const text = await peekAt(files, card);
    if (text.ok && isRepaired({ card, before, now: text.value }, held)) repaired += 1;
  }
  return repaired;
};

// The notes that belong to a card: its own, and those of the files that a zip or a saved mail unpacked into its folder.
const notesOf = (card: string, held: ReadonlyArray<string>): ReadonlyArray<string> => {
  const file = fileOf(card);
  return [card, ...held.filter((path) => path.startsWith(`${file.slice(0, file.lastIndexOf('.'))}/`))];
};

// The notes that a repair still has to write among these files: those of each card that lacks a part. A saved mail whose card
// shows no loss and is as this version wrote it is none: only a change at the source writes that one again.
export const notesToRepair = async (files: Reading, held: ReadonlyArray<string>, isDone?: (card: string, text: string) => Promise<boolean>): Promise<ReadonlyArray<string>> => {
  const notes: string[] = [];
  for (const [card, text] of await findCutCards(files, held)) {
    const isRead = text !== undefined && isSavedMail(card) && !showsLoss(card, text) && (await isDone?.(card, text)) === true;
    if (!isRead) notes.push(...notesOf(card, held));
  }
  return notes;
};
