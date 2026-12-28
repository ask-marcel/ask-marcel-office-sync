import { parseJson } from './utilities/parse-json.ts';

// The files that a run moves out of the way since somebody changed them, written down before the move, by the place where each one
// goes. An entry stays until a run has said where the file is, so a run that is stopped in between leaves none unnamed.
export const KEPT_MOVES_FILE = '.kept-moves.json';

const VERSION = 1;

// Both from the folder of the knowledge base.
export type KeptMove = { readonly from: string; readonly to: string };

export const serializeKeptMoves = (moves: ReadonlyArray<KeptMove>): string => `${JSON.stringify({ version: VERSION, moves }, undefined, 2)}\n`;

const fieldsOf = (value: unknown): Partial<Record<string, unknown>> => (typeof value === 'object' ? { ...value } : {});

const isMove = (value: unknown): value is KeptMove => {
  const move = fieldsOf(value);
  return typeof move['from'] === 'string' && typeof move['to'] === 'string';
};

// Nothing from a damaged list: each file is safe where it is, and only its name is not said.
export const parseKeptMoves = (raw: string): ReadonlyArray<KeptMove> => {
  const parsed = parseJson(raw);
  const list = parsed.ok ? fieldsOf(parsed.value)['moves'] : [];
  return Array.isArray(list) ? list.filter(isMove) : [];
};
