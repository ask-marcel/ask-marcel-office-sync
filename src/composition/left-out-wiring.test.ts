import { describe, expect, it } from 'bun:test';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import type { LoggerFake } from '../test-helpers/logger-fake.ts';
import { createOpenSourcesFake } from '../test-helpers/open-sources-fake.ts';
import { createPlanReaderFake } from '../test-helpers/plan-reader-fake.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import { createTeamReaderFake } from '../test-helpers/team-reader-fake.ts';
import { ok } from '../domain/result.ts';
import type { UpdateInput } from '../use-cases/update-when-stale.ts';
import { buildDeps } from './build-deps.ts';
import { readConfig } from './config.ts';

const FILE = 'kb/.new-sources.json';
const TEAM = { id: 't1', name: 'Contoso' };
const SITE = {
  id: 's1',
  name: 'Fair',
  webUrl: 'https://contoso.sharepoint.com/sites/fair',
};
const CHANNELS = [
  { id: 'c1', name: 'General' },
  { id: 'c2', name: 'Later' },
];
const LIBRARIES = [
  { id: 'd1', name: 'Documents', webUrl: `${SITE.webUrl}/Documents` },
  { id: 'd2', name: 'Later', webUrl: `${SITE.webUrl}/Later` },
];

const storeFiles = (more: Parameters<typeof createFilesFake>[0] = {}): FilesFake =>
  createFilesFake({
    directories: {
      kb: ['Teams', 'SharePoint sites'],
      'kb/Teams': ['Contoso'],
      'kb/SharePoint sites': ['Fair'],
    },
    texts: {
      'kb/Teams/Contoso/.sync-state.json': JSON.stringify({
        version: 1,
        source: { kind: 'team', ...TEAM },
        lastRun: '2026-12-01T00:00:00Z',
        channels: { c1: { name: 'General', posts: {} } },
      }),
      'kb/SharePoint sites/Fair/.sync-state.json': JSON.stringify({
        version: 1,
        source: { kind: 'site', ...SITE },
        lastRun: '2026-12-01T00:00:00Z',
        drives: { d1: { name: 'Documents', items: {} } },
      }),
    },
    ...more,
  });

type Ran = { readonly logger: LoggerFake; readonly failed: ReadonlyArray<string> };

const runOn = async (files: FilesFake, now: string, count: number, asked: Partial<UpdateInput> = {}, answers: ReadonlyArray<string> = []): Promise<Ran> => {
  const [channels, drives, logger] = [CHANNELS.slice(0, count), LIBRARIES.slice(0, count), createLoggerFake()];
  const { runSync, tellNew } = buildDeps(
    readConfig({
      env: {},
      interactive: false,
      timezone: '',
      machineTimezone: 'UTC',
    }),
    {
      files,
      logger,
      reader: createDriveReaderFake({ sites: [SITE], drives }),
      team: createTeamReaderFake({
        teams: [TEAM],
        channels: { t1: channels },
        deltaLinks: { c1: 'next', c2: 'next' },
      }),
      plan: createPlanReaderFake(),
      openSources: createOpenSourcesFake({
        teams: [TEAM],
        channels: { t1: channels },
        sites: [SITE],
        libraries: { s1: drives },
      }),
      wait: async () => new Promise(() => undefined),
      prompt: createPromptFake([...answers]),
      clock: createClockFake(now),
    }
  );
  const input: UpdateInput = {
    command: 'update',
    driveIds: [],
    maxBytes: 1000,
    concurrency: 1,
    dryRun: false,
    ...asked,
  };
  const ran = await runSync(input);
  await tellNew({
    input,
    ran,
    hold: async (_, work) => ok(await work()),
  });
  return { logger, failed: ran.ok ? ran.value.flatMap(({ notes }) => notes.failed.map(({ path }) => path)) : ['the run stopped'] };
};

const joinedIn = (files: FilesFake): ReadonlyArray<string> => JSON.parse(files.written.get(FILE) ?? '{}').joined.map(({ id }: { id: string }) => id);

const [DAY_1, BETWEEN, DAY_2] = ['2026-12-01T08:00:00Z', '2026-12-01T12:00:00Z', '2026-12-02T08:00:00Z'];
// What a person asks for between the two looks, when the second channel and the second library are there. The site is row 1, and the team is row 2.
const TEAM_PICKED = [{ command: 'sync', since: 'all' }, ['2', '1']] as const;
const SITE_PICKED = [{ command: 'sync', since: 'all' }, ['1', '1']] as const;
const SITE_NAMED = [{ command: 'sync', siteId: 's1', driveIds: ['d1'] }, []] as const;

describe('a part that was made after the last look, and that the person did not choose', () => {
  it.each([
    ['a channel, in the picker', TEAM_PICKED, ['d2']],
    ['a library, in the picker', SITE_PICKED, ['c2']],
    ['a library, on the command line', SITE_NAMED, ['c2']],
  ])('stays out: %s', async (_, [asked, answers], others) => {
    const files = storeFiles();
    await runOn(files, DAY_1, 1);
    await runOn(files, BETWEEN, 2, asked, answers);
    await runOn(files, DAY_2, 2);

    expect(joinedIn(files)).toEqual(others);
  });

  it.each([
    ['a channel', TEAM_PICKED, { kind: 'channel', id: 'c2', name: 'Later', parent: { kind: 'team', ...TEAM } }],
    ['a library', SITE_NAMED, { kind: 'library', id: 'd2', name: 'Later', parent: { kind: 'site', id: 's1', name: 'Fair' } }],
  ])('is kept as known, and nothing else is: %s', async (_, [asked, answers], leftOut) => {
    const files = storeFiles();
    await runOn(files, DAY_1, 1);
    const before = JSON.parse(files.written.get(FILE) ?? '{}');
    await runOn(files, BETWEEN, 2, asked, answers);

    expect(JSON.parse(files.written.get(FILE) ?? '{}')).toEqual({ ...before, known: [...before.known, leftOut] });
  });

  it('is nothing when the person takes the whole list, and the file is not written', async () => {
    const files = storeFiles();
    await runOn(files, DAY_1, 1);
    const writes = files.writeLog.filter((path) => path === FILE).length;
    await runOn(files, BETWEEN, 2, { ...SITE_NAMED[0], driveIds: ['d1', 'd2'] });

    expect(files.writeLog.filter((path) => path === FILE)).toHaveLength(writes);
  });

  it('comes in when the run between was a dry run, which decides nothing', async () => {
    const files = storeFiles();
    await runOn(files, DAY_1, 1);
    const before = files.written.get(FILE);
    await runOn(files, BETWEEN, 2, { ...SITE_NAMED[0], dryRun: true });
    expect(files.written.get(FILE)).toBe(before ?? '');

    await runOn(files, DAY_2, 2);
    expect(joinedIn(files)).toEqual(['c2', 'd2']);
  });

  it('makes no file when there was no look yet', async () => {
    const files = storeFiles();
    await runOn(files, DAY_1, 2, SITE_NAMED[0]);

    expect(files.written.has(FILE)).toBe(false);
  });

  it('is said in the log when the disk refuses the file', async () => {
    const first = storeFiles();
    await runOn(first, DAY_1, 1);
    const files = storeFiles({
      texts: Object.fromEntries(first.written),
      failWritesMatching: FILE,
    });
    const { logger } = await runOn(files, BETWEEN, 2, SITE_NAMED[0]);

    expect(logger.calls).toContainEqual({
      level: 'warn',
      event: 'new-sources.left-out-unwritten',
      meta: { cause: 'write-failed' },
    });
  });
});

const partsIn = (files: FilesFake): ReadonlyArray<ReadonlyArray<string>> => {
  const stateOf = (folder: string): Record<string, object> => JSON.parse(files.written.get(`kb/${folder}/.sync-state.json`) ?? '{}');
  return [Object.keys(stateOf('Teams/Contoso')['channels'] ?? {}), Object.keys(stateOf('SharePoint sites/Fair')['drives'] ?? {})];
};

describe('a part that joined, and that the person leaves out before it is copied', () => {
  it.each([
    ['a channel, in the picker', TEAM_PICKED, 'd2', [['c1'], ['d1', 'd2']]],
    ['a library, on the command line', SITE_NAMED, 'c2', [['c1', 'c2'], ['d1']]],
  ])('stays out, and each run is complete: %s', async (_, [asked, answers], other, copied) => {
    const files = storeFiles();
    await runOn(files, DAY_1, 1);
    await runOn(files, DAY_2, 2);
    expect(joinedIn(files)).toEqual(['c2', 'd2']);

    const failed = [
      await runOn(files, '2026-12-02T09:00:00Z', 2, asked, answers),
      await runOn(files, '2026-12-02T09:30:00Z', 2, { scope: { only: ['plan'] } }),
      await runOn(files, '2026-12-02T10:00:00Z', 2),
    ].map((ran) => ran.failed);

    expect(failed).toEqual([[], [], []]);
    expect(joinedIn(files)).toEqual([other]);
    expect(partsIn(files)).toEqual(copied);
  });

  it('comes in after a dry run that left it out', async () => {
    const files = storeFiles();
    await runOn(files, DAY_1, 1);
    await runOn(files, DAY_2, 2);
    expect((await runOn(files, '2026-12-02T09:00:00Z', 2, { ...SITE_NAMED[0], dryRun: true })).failed).toHaveLength(0);
    await runOn(files, '2026-12-02T10:00:00Z', 2);

    expect(partsIn(files)).toEqual([
      ['c1', 'c2'],
      ['d1', 'd2'],
    ]);
  });

  it.each([
    ['joined already', 2],
    ['did not join yet', 1],
  ])('comes in after a run that stopped at a wrong library id, when it %s', async (_, countOnDay2) => {
    const files = storeFiles();
    await runOn(files, DAY_1, 1);
    await runOn(files, DAY_2, countOnDay2);
    expect((await runOn(files, '2026-12-02T09:00:00Z', 2, { ...SITE_NAMED[0], driveIds: ['typo'] })).failed).toEqual(['the run stopped']);
    await runOn(files, '2026-12-03T08:00:00Z', 2);
    await runOn(files, '2026-12-04T08:00:00Z', 2);

    expect(partsIn(files)).toEqual([
      ['c1', 'c2'],
      ['d1', 'd2'],
    ]);
  });
});
