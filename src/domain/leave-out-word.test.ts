import { expect, it } from 'bun:test';
import { parseLeaveOutWord } from './leave-out-word.ts';

it('an address is a sender, in small letters', () => {
  expect(parseLeaveOutWord(' Wiki@Contoso.com ')).toEqual({ kind: 'address', address: 'wiki@contoso.com' });
});

it('ten signs of a hash are a thread id, and more or fewer are not', () => {
  expect(parseLeaveOutWord('CA0DF2C95A')).toEqual({ kind: 'thread', threadId: 'ca0df2c95a' });
  expect(parseLeaveOutWord('ca0df2c95')).toEqual({ kind: 'mail', id: 'ca0df2c95' });
  expect(parseLeaveOutWord('ca0df2c95az')).toEqual({ kind: 'mail', id: 'ca0df2c95az' });
  expect(parseLeaveOutWord('ga0df2c95a')).toEqual({ kind: 'mail', id: 'ga0df2c95a' });
  expect(parseLeaveOutWord('ca0df2c95g')).toEqual({ kind: 'mail', id: 'ca0df2c95g' });
});

it('a Graph id and a Message-ID in its brackets are a mail, as they were written', () => {
  expect(parseLeaveOutWord('AAMkAGI2_-/+Zz=')).toEqual({ kind: 'mail', id: 'AAMkAGI2_-/+Zz=' });
  expect(parseLeaveOutWord(' <Ab.1@Contoso.com>')).toEqual({ kind: 'mail', id: '<Ab.1@Contoso.com>' });
});

it('a name, a domain and an address inside other words are nothing that can be left out', () => {
  for (const text of [
    '',
    ' ',
    'the wiki',
    '@contoso.com',
    'wiki@',
    'Wiki <wiki@contoso.com>',
    'a@b@c',
    '<a@contoso.com',
    'a@contoso.com>',
    '<a b@contoso.com>',
    'contoso.com',
    '<>',
  ])
    expect(parseLeaveOutWord(text)).toBeUndefined();
});
