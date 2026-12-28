import { describe, expect, it } from 'bun:test';
import { parseKeptMoves, serializeKeptMoves } from './kept-moves.ts';

const MOVE = { from: 'Mailbox/a.md', to: '_archive/kept/Mailbox/a.md' };

describe('the list of the moves', () => {
  it('reads as it was written', () => {
    expect(parseKeptMoves(serializeKeptMoves([MOVE]))).toEqual([MOVE]);
  });

  it('keeps of a damaged list only what is a move', () => {
    const entries = [null, 3, 'text', {}, { from: 'a' }, { from: 'a', to: 1 }, { from: 1, to: 'b' }, MOVE];
    expect(parseKeptMoves(JSON.stringify({ moves: entries }))).toEqual([MOVE]);
  });

  it('is empty when it holds no list', () => {
    for (const text of ['', '{', 'null', '3', '"text"', '{}', '{"moves":"text"}', '[]']) expect(parseKeptMoves(text)).toStrictEqual([]);
  });
});
