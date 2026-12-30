import { expect, it } from 'bun:test';
import { emptyMailboxState, parseMailboxState, serializeMailboxState, threadsToConvertAgain, withUnsweptFolders } from './mail-state.ts';
import type { MailboxState, SimpleMark, ThreadRecord } from './mail-state.ts';

const record = (simple?: SimpleMark): ThreadRecord => ({
  folder: 'f',
  conversationIds: ['c'],
  file: 'threads/f/a.md',
  messageIds: ['m'],
  lastMessage: '2026-12-18T09:00:00Z',
  attachments: [],
  inlineImages: [],
  ...(simple === undefined ? {} : { simple }),
});

const MARK = { count: 3, day: '2026-12-18', library: '1.0.0' };

const read = (state: MailboxState): MailboxState | undefined => {
  const parsed = parseMailboxState(JSON.parse(serializeMailboxState(state)));
  return parsed.ok ? parsed.value : undefined;
};

it('the mark of a note with plain text comes back from the disk, and a note without one has none', () => {
  const back = read({ ...emptyMailboxState(), threads: { a: record(MARK), b: record() } });

  expect([back?.threads['a']?.simple, back?.threads['b'] !== undefined && 'simple' in back.threads['b']]).toStrictEqual([MARK, false]);
});

it('a mark that is cut is one that is due, and one that is no mark counts as none', () => {
  const texts = { ...emptyMailboxState(), threads: { a: { ...record(), simple: { count: 2 } }, b: { ...record(), simple: 'yes' }, c: { ...record(), simple: { count: 'two' } } } };
  const parsed = parseMailboxState(JSON.parse(JSON.stringify(texts)));

  expect(parsed.ok ? Object.values(parsed.value.threads).map(({ simple }) => simple) : []).toStrictEqual([{ count: 2, day: '', library: '' }, undefined, undefined]);
});

it('only the notes with a mark that is due are written again, in the order of their names', () => {
  const threads = { c: record(MARK), a: record(MARK), b: record({ ...MARK, count: 1 }), d: record() };

  expect(threadsToConvertAgain(threads, ({ count }) => count === 3)).toStrictEqual(['a', 'c']);
});

it('the folders left out are those of this list, and with a queue that waits also those of the list before', () => {
  const state = { ...emptyMailboxState(), unsweptFolders: { z: 'Sent', a: 'Old name' } };
  const folders = [{ id: 'a', name: 'New name', childCount: 0, itemCount: 0 }];

  expect(withUnsweptFolders(state, folders).unsweptFolders).toStrictEqual({ a: 'New name' });
  expect(Object.entries(withUnsweptFolders(state, folders, true).unsweptFolders)).toStrictEqual([
    ['a', 'New name'],
    ['z', 'Sent'],
  ]);
});
