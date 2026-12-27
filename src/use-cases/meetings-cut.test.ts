import { describe, expect, it } from 'bun:test';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { FOLDERS, MEETING, run } from '../test-helpers/repair-world.ts';
import type { World } from '../test-helpers/repair-world.ts';

const CUT = '| Region;Amount |  |\n| --- | --- |\n| North;1 | 50 |';
const RIGHT = '| Region | Amount |\n| --- | --- |\n| North | 1,50 |';
const STATE = 'kb/Calendar/.sync-state.json';
const table = (id: string): { id: string; name: string; contentType: string; size: number } => ({ id, name: `${id}.csv`, contentType: '', size: 10 });

// Two meetings with one table each. The file of the second one does not come in the later run.
const worldOf = (text: string, isLater: boolean): World => ({
  text,
  now: isLater ? '2026-09-11T10:00:00Z' : '2026-09-10T10:00:00Z',
  calendar: {
    changes: isLater ? [] : ['e1', 'e2'].map((id) => ({ id, removed: false })),
    events: { e1: MEETING, e2: { ...MEETING, id: 'e2', subject: 'Budget' } },
    attachments: { e1: [table('North')], e2: [table('South')] },
    markdown: { North: text, South: text },
    failListing: isLater ? ['e2'] : [],
  },
});

const older = async (): Promise<FilesFake> => {
  const files = createFilesFake(FOLDERS);
  await run(files, { calendar: true, command: 'sync' }, worldOf(CUT, false));
  return files;
};

describe('the wrong tables of two meetings, when only one file comes', () => {
  it('are told on two lines, one for each', async () => {
    const lines = (await run(await older(), { calendar: true }, worldOf(RIGHT, true))).split('\n');

    const first = lines.findIndex((line) => line.endsWith('It was read again.'));

    expect(lines[first]).toStartWith('1 file of Calendar');
    expect(lines[first + 1]).toMatch(/^1 CSV file of Calendar.+South\.csv\.md$/);
  });

  it('never stop the run when the disk does not give the record one time, and no table is told that is not there', async () => {
    let refused = 0;
    for (let at = 1; at <= 12; at += 1) {
      const files = await older();
      let reads = 0;
      const readText: FilesFake['readText'] = async (path) => {
        if (path === STATE) reads += 1;
        if (path !== STATE || reads !== at) return files.readText(path);
        refused += 1;
        return { ok: false, error: { kind: 'read-failed', path, message: 'held open' } };
      };
      const shown = await run({ ...files, readText }, { calendar: true }, worldOf(RIGHT, true));

      for (const line of shown.split('\n').filter((one) => one.includes('can be wrong'))) expect(line).toMatch(/^.*1 CSV file .+South\.csv\.md/);
    }
    expect(refused).toBeGreaterThan(1);
  });
});
