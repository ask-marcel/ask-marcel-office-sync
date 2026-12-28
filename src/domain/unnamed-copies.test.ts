import { describe, expect, it } from 'bun:test';
import { parseUnnamedCopies, unnamedCopyLine } from './unnamed-copies.ts';

describe('the list of the copies that no run has named', () => {
  it('gives back each copy one time, for the cause that came last', () => {
    const lines = [unnamedCopyLine({ copy: 'a.md', cause: 'unknown' }), unnamedCopyLine({ copy: 'b.md', cause: 'again' }), unnamedCopyLine({ copy: 'a.md', cause: 'changed' })];

    expect(parseUnnamedCopies(lines.join(''))).toEqual([
      { copy: 'a.md', cause: 'changed' },
      { copy: 'b.md', cause: 'again' },
    ]);
  });

  it('leaves out a line that is not whole, or that says nothing of a copy', () => {
    const lines = ['{"copy":"a.m', 'null', '7', '{"copy":1,"cause":"changed"}', '{"copy":"b.md","cause":"other"}', '{"copy":"c.md"}', '', '{"copy":"d.md","cause":"changed"}'];

    expect(parseUnnamedCopies(lines.join('\n'))).toEqual([{ copy: 'd.md', cause: 'changed' }]);
  });

  it('says of which note a copy is and what was in it, and nothing of that when a part is missing', () => {
    const of = { note: 'Mailbox/a.md', code: 'c1' };
    const lines = [
      unnamedCopyLine({ copy: 'a.md', cause: 'changed', of }),
      '{"copy":"b.md","cause":"again","note":"Mailbox/b.md"}\n',
      '{"copy":"c.md","cause":"again","code":"c1"}\n',
    ];

    expect(parseUnnamedCopies(lines.join(''))).toEqual([
      { copy: 'a.md', cause: 'changed', of },
      { copy: 'b.md', cause: 'again' },
      { copy: 'c.md', cause: 'again' },
    ]);
  });
});
