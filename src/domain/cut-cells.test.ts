import { describe, expect, it } from 'bun:test';
import { hasCutCells, isCutAnew } from './cut-cells.ts';

const table = (...rows: ReadonlyArray<string>): string => ['---', 'path: a;b.csv', '---', '', rows[0] ?? '', '| --- | --- |', ...rows.slice(1), ''].join('\n');

const SEMI = table('| Region;Amount |  |', '| North;1 | 50 |');

describe('the note of a CSV that was cut at the wrong places', () => {
  it('has a semicolon or a tab in at least half of its rows, or names the separator', () => {
    expect(hasCutCells('a.csv', SEMI)).toBe(true);
    expect(hasCutCells('A.CSV', table('| Region\tAmount |', '| North\t1 |'))).toBe(true);
    expect(hasCutCells('a.csv', table('| sep=; |', '| x | y |', '| x | y |'))).toBe(true);
    expect(hasCutCells('a.csv', table('| a;b | c |', '| a | b |'))).toBe(true);
  });

  it('is not one with a semicolon in fewer rows, or in the sentences of its texts, nor one of another kind', () => {
    expect(hasCutCells('a.csv', table('| a | b |', '| a;b | c |', '| a | c |'))).toBe(false);
    expect(hasCutCells('a.csv', table('| Name | Note |', '| Li | late; ask her |'))).toBe(false);
    expect(hasCutCells('a.csv', table('| Name | Note |', '| Li | late |'))).toBe(false);
    expect(hasCutCells('a.xlsx', SEMI)).toBe(false);
    expect(hasCutCells('a.csv', '---\npath: a;b\n---\n\nNo table; here;it is\n')).toBe(false);
    expect(hasCutCells('a.csv', '')).toBe(false);
  });
});

describe('a table with its cells in the right places', () => {
  const old = '| Region;Amount |  |\n| --- | --- |\n| North;1 | 50 |';

  it('has the same words and numbers as the old one', () => {
    expect(isCutAnew(old, '| Region | Amount |\n| --- | --- |\n| North | 1,50 |')).toBe(true);
    expect(isCutAnew('- a.csv — | x;y |  | | --- | --- | | 1;2 | 5 |', '- a.csv — | x | y | | --- | --- | | 1 | 2,5 |')).toBe(true);
    expect(isCutAnew('| sep=; |\n| --- |\n| a;b |', '| a | b |\n| --- | --- |')).toBe(true);
  });

  it('is not the old one when somebody wrote in that, or when it has no table', () => {
    expect(isCutAnew(`${old}\n\nAsk Ben`, '| Region | Amount |\n| --- | --- |\n| North | 1,50 |')).toBe(false);
    expect(isCutAnew(old, '| Region | Amount |\n| --- | --- |\n| North | 1,60 |')).toBe(false);
    expect(isCutAnew('One; two', 'One, two')).toBe(false);
  });
});
