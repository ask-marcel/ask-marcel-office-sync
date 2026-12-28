// No page keeps the line of a note that a prune deleted, wherever a prune before it was killed.
import { describe, expect, it } from 'bun:test';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { copyOf } from '../test-helpers/killed-files.ts';
import { prune } from '../test-helpers/prune-world.ts';
import { wholeCopy, withFolders } from '../test-helpers/whole-copy-world.ts';

const PAGE = /\/(?:_index\.md|_board\.md|_agenda\.jsonl|_meta\/people\.jsonl)$/;

const pagesOf = (files: FilesFake): Readonly<Record<string, string>> =>
  Object.fromEntries([...files.written].filter(([path]) => PAGE.test(path) && !path.startsWith('kb/_archive/')).toSorted(([left], [right]) => left.localeCompare(right)));

// The agenda of the copy, with a line for each event note that it holds.
const withAgendaLines = (files: FilesFake): FilesFake => {
  const notes = [...files.written.keys()].filter((path) => /^kb\/Calendar\/.*Offsite.*\.md$/.test(path));
  const line = { event_id: 'e', series_id: null, start: '2026-09-08T09:00:00Z', end: '2026-09-08T10:00:00Z', subject: 'Offsite', my_response: 'accepted', cancelled: false };
  files.written.set('kb/Calendar/_agenda.jsonl', notes.map((path) => `${JSON.stringify({ ...line, note: path.slice(3) })}\n`).join(''));
  return files;
};

// The first task of To Do and of Planner is done since the day of its note.
const withDoneTasks = (files: FilesFake): FilesFake => {
  const done = { 'kb/To Do/Tasks/.sync-state.json': 'completed', 'kb/Planner/Move/.sync-state.json': '100' };
  for (const [path, status] of Object.entries(done)) {
    const state = JSON.parse(files.written.get(path) ?? '{}') as { readonly ages?: object; readonly tasks: Record<string, { readonly marks: object }> };
    const task = state.tasks['t1'];
    const tasks = { ...state.tasks, t1: { ...task, marks: { ...task?.marks, status } } };
    files.written.set(path, JSON.stringify({ ...state, tasks, ages: { ...state.ages, t1: { completed: '2026-09-08' } } }));
  }
  return files;
};

describe('the pages that list the notes', () => {
  it('are the same after a kill and one more prune as after one that was never stopped', async () => {
    const start = withDoneTasks(withAgendaLines(await wholeCopy()));
    const whole = { most: Infinity, steps: 0 };
    const never = withFolders(copyOf(start));
    await prune(never, { stop: whole });
    const wanted = pagesOf(never);
    const before = pagesOf(start);
    const listed = ['Calendar/_agenda.jsonl', 'To Do/Tasks/_index.md', 'Planner/Move/_board.md', 'Chats/Budget/_index.md', 'Teams/Leads/General/_index.md'];
    expect(listed.filter((page) => wanted[`kb/${page}`] === before[`kb/${page}`])).toStrictEqual([]);

    const wrong: string[] = [];
    for (let most = 1; most < whole.steps; most += 1) {
      const files = withFolders(copyOf(start));
      await prune(files, { stop: { most, steps: 0 } });
      await prune(files);
      const pages = pagesOf(files);
      for (const path of new Set([...Object.keys(wanted), ...Object.keys(pages)])) if (pages[path] !== wanted[path]) wrong.push(`killed after ${most}: ${path}`);
    }
    expect(whole.steps).toBeGreaterThan(20);
    expect(wrong).toStrictEqual([]);
  });
});
