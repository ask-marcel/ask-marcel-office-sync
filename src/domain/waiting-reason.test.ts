import { expect, it } from 'bun:test';
import { problemLines } from './problem-row.ts';
import type { ReportEntry, ReportNotes } from './report.ts';
import { FILE_WAITS, unfinishedNote, waitingNotes } from './waiting-reason.ts';

const NONE: ReportNotes = { skipped: [], failed: [], givenUp: [], archived: [] };

const rowOf = (entry: ReportEntry | undefined, list: 'failed' | 'gaveUp' = 'failed'): Record<string, unknown> => {
  const [line = '{}'] = problemLines('2026-11-17T09:00:02Z', [{ kind: 'mailbox', source: 'Mailbox', notes: { ...NONE, [list]: [entry] } }]);
  return JSON.parse(line) as Record<string, unknown>;
};

// The fields of a waiting item, which follow those of every row.
const waitsIn = (row: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(row).slice(12));

const PART = '12 of 275 messages are read, and its note is not written yet, because its time in this run was over: the next run goes on from there';
const TIME = 'not read yet, because the time of its source in this run was over: the next run goes on';

it('the row of a conversation that is read in part gives its subject and how far it is, and no id as a subject', () => {
  const row = rowOf(unfinishedNote('Budget', 'Budget', { read: 12, total: 275 }));

  expect(row).toMatchObject({ version: 1, list: 'failed', item: 'Budget', message: PART });
  expect(waitsIn(row)).toStrictEqual({ waits: 'conversation', subject: 'Budget', read: 12, total: 275 });
  expect(waitsIn(rowOf(unfinishedNote('thread', '', { read: 1, total: 2 })))).toMatchObject({ subject: null });
  expect(waitsIn(rowOf(unfinishedNote('conv-1', undefined, { read: 1, total: 2 })))).toMatchObject({ subject: null });
});

it('the row of what the run did not come to gives how many of what', () => {
  const rows = [waitingNotes(5, 'folders'), waitingNotes(1, 'conversations'), waitingNotes(0, 'threads')].flatMap((notes) => notes.map((note) => rowOf(note)));

  expect(rows.map(({ item, message }) => [item, message])).toStrictEqual([
    ['5 folders', TIME],
    ['1 conversation', TIME],
  ]);
  expect(rows.map(waitsIn)).toStrictEqual([
    { waits: 'not-read', count: 5, what: 'folders' },
    { waits: 'not-read', count: 1, what: 'conversations' },
  ]);
});

it('the row of a file of a waiting conversation says so, but not in another list', () => {
  const file = { path: 'Plan.pdf', reason: FILE_WAITS };

  expect(rowOf(file)['message']).toBe('throttled: the time of its conversation in this run was over, and the next run goes on with its files');
  expect([waitsIn(rowOf(file)), waitsIn(rowOf(file, 'gaveUp'))]).toStrictEqual([{ waits: 'file' }, {}]);
});

it.each([
  'throttled: the server is busy',
  'failed at time: its time in this run was over, so this source stopped here. What is saved stays',
  'no folder was read, so new mail is missing, and the next run asks again: busy',
])('the row of a fault has no such field: %s', (reason) => {
  expect(waitsIn(rowOf({ path: 'Mailbox', reason }))).toStrictEqual({});
});
