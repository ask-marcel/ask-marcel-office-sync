import { describe, expect, it } from 'bun:test';
import type { DriveItem } from '../domain/drive-item.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { BUSY, FOLDERS, message, run } from '../test-helpers/repair-world.ts';
import type { World } from '../test-helpers/repair-world.ts';

const CUT = '| Region;Amount |  |\n| --- | --- |\n| North;1 | 50 |';
const RIGHT = '| Region | Amount |\n| --- | --- |\n| North | 1,50 |';
const ASK = { siteId: 's1', driveIds: ['d1'] };
const table = (id: string): DriveItem => ({
  id,
  name: `${id}.csv`,
  kind: 'file',
  size: 10,
  path: `${id}.csv`,
  lastModified: message.received,
  cTag: 'v1',
  webUrl: `https://contoso.sharepoint.com/sites/papers/${id}.csv`,
});
const items = { North: table('North'), South: table('South') };

const worldOf = (text: string, drive: World['drive']): World => ({ text, drive: { items, markdown: { North: text, South: text }, ...drive } });

const older = async (): Promise<FilesFake> => {
  const files = createFilesFake(FOLDERS);
  await run(files, { ...ASK, command: 'sync' }, worldOf(CUT, { pages: [{ items: Object.values(items), deltaLink: 'c1', skipped: 0 }] }));
  return files;
};
const QUIET = { pages: [{ items: [], deltaLink: 'c2', skipped: 0 }] };

describe('the wrong tables of a library', () => {
  it('are told on two lines when only one file comes, one for each', async () => {
    const lines = (await run(await older(), ASK, worldOf(RIGHT, { ...QUIET, failItems: { South: BUSY } }))).split('\n');
    const first = lines.findIndex((line) => line.endsWith('It was read again.'));

    expect(lines[first]).toStartWith('1 file of Papers');
    expect(lines[first + 1]).toMatch(/^1 CSV file of Papers.+South\.csv\.md$/);
  });

  it('are not told by a run that did not look for them, since it writes nothing or the library could not be listed', async () => {
    const files = await older();
    const dry = await run(files, { ...ASK, dryRun: true }, worldOf(RIGHT, QUIET));
    const unread = await run(files, ASK, worldOf(RIGHT, { failCursors: { c1: BUSY } }));

    expect(files.written.get('kb/_sync-report.md')).toContain('its documents could not be listed');
    for (const shown of [dry, unread]) expect(shown).not.toContain('can be wrong');
  });
});
