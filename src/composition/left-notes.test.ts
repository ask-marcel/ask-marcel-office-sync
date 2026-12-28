import { describe, expect, it } from 'bun:test';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { copyOf, killedAfter } from '../test-helpers/killed-files.ts';
import { ASKED, LEFT_OR_BACK, LIST, archivedIn, emptyDisk, linesOf, runOn, strayIn } from '../test-helpers/left-notes-world.ts';
import type { Turn } from '../test-helpers/left-notes-world.ts';
import { withFolders } from '../test-helpers/whole-copy-world.ts';

// Many runs in one test: a busy computer takes longer for them than the 5 seconds that a test has.
const LONG = 60_000;

const FIRST: Turn = { day: '2026-09-10' };
const NEW_TITLES: Turn = { day: '2026-09-12', end: ' new' };
const SAME_TITLES: Turn = { day: '2026-09-13', end: ' new' };
const NEWER_TITLES: Turn = { day: '2026-09-13', end: ' newer' };
const GONE: Turn = { day: '2026-09-13', end: ' new', isGone: true };

const MADE = emptyDisk();
await runOn(MADE, FIRST);

type Case = { readonly name: string; readonly from: () => FilesFake; readonly killed: Turn; readonly after: Turn };

const again = (): FilesFake => withFolders(copyOf(MADE));

const CASES: ReadonlyArray<Case> = [
  { name: 'a first copy, and every title is another one then', from: emptyDisk, killed: FIRST, after: NEW_TITLES },
  { name: 'a first copy, and every item is gone then', from: emptyDisk, killed: FIRST, after: GONE },
  { name: 'an update with new titles, and every title is another one then', from: again, killed: NEW_TITLES, after: NEWER_TITLES },
  { name: 'an update with new titles, and every item is gone then', from: again, killed: NEW_TITLES, after: GONE },
  { name: 'an update with new titles, and nothing changed then', from: again, killed: NEW_TITLES, after: SAME_TITLES },
];

type Asked = (typeof ASKED)[string];

// Kills a run after each of its writes, and gives each disk to `check`. The run of the last number is not killed.
const killedAnywhere = async (from: () => FilesFake, turn: Turn, asked: Asked, check: (disk: FilesFake, most: number) => Promise<void>): Promise<number> => {
  for (let most = 1; most < 500; most += 1) {
    const disk = from();
    const isKilled = await runOn(disk, turn, asked, killedAfter(disk, most).files).then(
      () => false,
      () => true
    );
    if (!isKilled) return most - 1;
    await check(disk, most);
  }
  throw new Error('killed every time');
};

const NOTHING = { unnamed: [], missing: [] };

describe('a run that was killed at any write', () => {
  for (const [source, asked] of Object.entries(ASKED)) {
    it(
      `leaves no file of the ${source} that no item has`,
      async () => {
        for (const { name, from, killed, after } of CASES) {
          const kills = await killedAnywhere(from, killed, asked, async (disk, most) => {
            // The mailbox first ends the work of the run before, and reads its folders in the run after that.
            if (source === 'mailbox') await runOn(disk, after, asked);
            const { outcome } = await runOn(disk, { ...after, day: '2026-09-14' }, asked);
            expect({ name, most, ok: outcome.ok, ...strayIn(disk), lines: linesOf(disk) }).toEqual({ name, most, ok: true, ...NOTHING, lines: [] });
          });
          expect(kills).toBeGreaterThan(3);
        }
      },
      LONG
    );

    it(
      `leaves none of the ${source} either when the next run is killed too`,
      async () => {
        await killedAnywhere(again, NEW_TITLES, asked, async (disk, most) => {
          for (const step of [2, 5, 9]) {
            const twice = withFolders(copyOf(disk));
            await runOn(twice, NEWER_TITLES, asked, killedAfter(twice, step).files).catch(() => undefined);
            for (const day of ['2026-09-14', '2026-09-15']) await runOn(twice, { ...GONE, day }, asked);
            expect({ most, step, ...strayIn(twice), lines: linesOf(twice) }).toEqual({ most, step, ...NOTHING, lines: [] });
          }
        });
      },
      LONG
    );
  }
});

describe('a run that nobody stops', () => {
  it(
    'moves nothing of its own and leaves no list',
    async () => {
      const disk = emptyDisk();
      const { shown } = await runOn(disk, FIRST);

      expect(shown).not.toMatch(LEFT_OR_BACK);
      expect(archivedIn(disk)).toStrictEqual([]);
      expect(disk.written.has(LIST)).toBe(false);
    },
    LONG
  );
});
