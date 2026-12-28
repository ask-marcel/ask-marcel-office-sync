import { describe, expect, it } from 'bun:test';
import { isBesideOneOf, isNewNotePath, isWaitingStill, leftNotesLine, namesInRecord, newNoteLine, parseNewNotes, sourceFolderOf } from './new-notes.ts';

const CODE = '0123456789abcdef0123456789abcdef';
const NOTE = { path: 'Mailbox/threads/a/budget.md', code: CODE, day: '2026-09-10', source: 'mailbox' };

describe('the paths of the list', () => {
  it('are those of the files of an item, in each kind of source that can leave one', () => {
    const watched = [
      ...['Mailbox/threads/a/budget.md', 'Mailbox/threads/a/_attachments/Seats.csv.md', 'Calendar/2026-09-08/Offsite.md', 'Chats/Budget/2026-09-08.md'],
      ...['People/Ben Roe.md', 'Group inboxes/Finance/threads/a/b.md', 'To Do/Tasks/undated/Call.md', 'Teams/Leads/General/2026-09-08/Launch.md'],
      ...['OneNote/Notes/Meetings/Kick-off.md', 'SharePoint lists/Papers/Issues.md', 'Planner/Move/To do/Book.md', 'Mailbox/a...b/c..md'],
    ];
    expect(watched.filter((path) => !isNewNotePath(path))).toStrictEqual([]);
  });

  it('are not those of a page of the tool, of its own files, of a site, or of a path that leads elsewhere', () => {
    const others = [
      ...['Mailbox/_index.md', 'Planner/Move/_board.md', 'Mailbox/.sync-state.json', 'Mailbox/_meta/a.md', 'Mailbox/_meta/deep/a.md', 'budget.md', 'Mailbox'],
      ...['SharePoint sites/Papers/a.md', 'OneDrive/a.md', 'Picked/a.md', '_archive/2026-09-10/Mailbox/a.md', '', 'kb/Mailbox/a.md'],
      ...['Mailbox/../../a.md', 'Mailbox/./a.md', 'Mailbox//a.md', '/Mailbox/a.md', 'Mailbox/a/', '../Mailbox/a.md'],
    ];
    expect(others.filter(isNewNotePath)).toStrictEqual([]);
  });
});

describe('a line of the list', () => {
  it('is read as it was written', () => {
    const other = { ...NOTE, path: 'People/Zoë "Z" Roe.md' };
    expect(newNoteLine(NOTE)).toBe(`{"path":"Mailbox/threads/a/budget.md","code":"${CODE}","day":"2026-09-10","source":"mailbox"}\n`);
    expect(parseNewNotes(newNoteLine(NOTE) + newNoteLine(other))).toEqual([NOTE, other]);
  });

  it('is left out when it is cut or not whole, and the others count', () => {
    const line = newNoteLine(NOTE);
    const bad = [
      ...[
        line.slice(0, -4),
        '',
        'null',
        '7',
        '[]',
        '{}',
        JSON.stringify({ ...NOTE, path: 7 }),
        JSON.stringify({ ...NOTE, code: 7 }),
        JSON.stringify({ ...NOTE, day: 7 }),
        JSON.stringify({ ...NOTE, source: 7 }),
      ],
      ...[JSON.stringify({ ...NOTE, code: `${CODE}0` }), JSON.stringify({ ...NOTE, code: `x${CODE}` }), JSON.stringify({ ...NOTE, day: '2026-09-101' })],
      ...[JSON.stringify({ ...NOTE, day: 'x2026-09-10' }), JSON.stringify({ ...NOTE, path: 'Mailbox/../a.md' })],
    ];
    expect(parseNewNotes(`${bad.join('\n')}\n${line}`)).toEqual([NOTE]);
  });

  it('waits for 60 days, also on a computer whose clock was wrong', () => {
    const waits = ['2026-09-10', '2026-11-09', '2026-11-10', '2026-07-12', '2026-07-11'].map((today) => isWaitingStill(NOTE, today));
    expect(waits).toEqual([true, true, false, true, false]);
  });

  it('is of the source in whose folder its file is', () => {
    expect([NOTE.path, 'Planner/Move/To do/Book.md'].map(sourceFolderOf)).toEqual(['Mailbox', 'Planner/Move']);
  });
});

describe('the names in a record', () => {
  it('count from the folder of the knowledge base and from that of the source, in any spelling of the disk', () => {
    const record = JSON.stringify({ a: 'kb/People/Ben.md', b: { note: 'Zoe\u0308.md', list: ['a "b".md'] }, n: 7, empty: '' });
    const names = namesInRecord(record, 'kb', 'People');
    expect(['people/ben.md', 'people/zo\u00eb.md', 'people/a "b".md'].filter((name) => !names.has(name))).toStrictEqual([]);
    expect(names.has('people/jane.md')).toBe(false);
  });
});

describe('a file beside a note', () => {
  it('belongs to the note in the folder above it, or to the note with the name of that folder', () => {
    const beside = 'Mailbox/threads/a/_attachments/Seats.csv.md';
    const answers = [['mailbox/threads/a/budget.md'], ['mailbox/threads/a.md'], ['mailbox/threads/ab/budget.md'], ['mailbox/threads/a/seats.csv'], []];
    expect(answers.map((notes) => isBesideOneOf(beside, notes))).toEqual([true, true, false, false, false]);
    expect(isBesideOneOf('Mailbox/threads/a/budget.md', ['mailbox/threads/a/other.md'])).toBe(false);
  });
});

describe('what a run says', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `People/${name}.md`);

  it('names what moved and what stayed, five names of each at most', () => {
    expect(leftNotesLine('kb', { moved: [], stayed: [], back: [] })).toBeUndefined();
    expect(leftNotesLine('kb', { moved: ['People/a.md'], stayed: [], back: [] })).toBe(
      'A run that was stopped, or a note that the disk refused, had left 1 file that no item has any more. Moved to kb/_archive/: kb/People/a.md.'
    );
    expect(leftNotesLine('kb', { moved: [], stayed: [], back: ['People/a.md'] })).toBe(
      'A stopped run had moved 1 file to kb/_archive/ that its source still has. Back in place: kb/People/a.md.'
    );
    expect(leftNotesLine('kb', { moved: six, stayed: six.slice(0, 5), back: [] })).toBe(
      'A run that was stopped, or a note that the disk refused, had left 6 files that no item has any more. Moved to kb/_archive/: kb/People/a.md, kb/People/b.md, kb/People/c.md, kb/People/d.md, kb/People/e.md and 1 more. ' +
        'A run that was stopped, or a note that the disk refused, had left 5 files that no item has any more, and somebody may have written there. Still in place: kb/People/a.md, kb/People/b.md, kb/People/c.md, kb/People/d.md, kb/People/e.md.'
    );
  });
});
