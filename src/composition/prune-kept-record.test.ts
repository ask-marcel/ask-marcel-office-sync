import { describe, expect, it } from 'bun:test';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { copyOf } from '../test-helpers/killed-files.ts';
import { prune } from '../test-helpers/prune-world.ts';
import { update, wholeCopy, withFolders } from '../test-helpers/whole-copy-world.ts';

// Many runs in one test: a busy computer takes longer for them than the 5 seconds that a test has.
const LONG = 60_000;

const RECORD = 'kb/.last-update.json';
const recordOf = (files: FilesFake): Readonly<Record<string, unknown>> => JSON.parse(files.written.get(RECORD) ?? '{}');

// The copy after an update, with a changed note in the mailbox and one in the group inbox.
const COPY = await wholeCopy();
await update(COPY);
const NOTES = [...COPY.written.keys()].filter((path) => path.includes('/threads/') && path.endsWith('.md'));
for (const path of NOTES) COPY.written.set(path, `${COPY.written.get(path) ?? ''}\nAsk Ben.\n`);
const KEPT = { count: NOTES.length, folders: ['_archive/kept'], run: '2026-12-02T10:00:00Z' };

describe('the command prune', () => {
  it('tells in the record of the last update how many changed files it kept, and an update after it leaves that there', async () => {
    const files = withFolders(copyOf(COPY));
    const before = recordOf(files);
    await prune(files);
    expect(NOTES.length).toBeGreaterThan(1);
    expect(recordOf(files)).toEqual({ ...before, kept_notes: KEPT });

    await update(files, '2026-12-03T10:00:00Z');
    expect(recordOf(files)).toMatchObject({ last_run: '2026-12-03T10:00:00Z', kept_notes: KEPT });
  });

  it(
    'tells it by the next prune wherever a kill came',
    async () => {
      const whole = { most: Infinity, steps: 0 };
      await prune(withFolders(copyOf(COPY)), { stop: whole });
      for (let most = 1; most < whole.steps; most += 1) {
        const files = withFolders(copyOf(COPY));
        await prune(files, { stop: { most, steps: 0 } });
        await prune(files);
        expect({ most, kept: recordOf(files)['kept_notes'] }).toEqual({ most, kept: KEPT });
      }
    },
    LONG
  );
});
