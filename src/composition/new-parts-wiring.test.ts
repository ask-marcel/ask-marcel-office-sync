import { describe, expect, it } from 'bun:test';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createOpenSourcesFake } from '../test-helpers/open-sources-fake.ts';
import type { OpenSourcesSeed } from '../test-helpers/open-sources-fake.ts';
import { createPlanReaderFake } from '../test-helpers/plan-reader-fake.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import { createTeamReaderFake } from '../test-helpers/team-reader-fake.ts';
import { ok } from '../domain/result.ts';
import type { UpdateInput } from '../use-cases/update-when-stale.ts';
import { buildDeps } from './build-deps.ts';
import { readConfig } from './config.ts';

const TEAM = { id: 't1', name: 'Contoso' };
const SITE = { id: 's1', name: 'Fair', webUrl: 'https://contoso.sharepoint.com/sites/fair' };
const TEAM_STATE = 'kb/Teams/Contoso/.sync-state.json';
const SITE_STATE = 'kb/SharePoint sites/Fair/.sync-state.json';
const CHANNELS = [
  { id: 'c1', name: 'General' },
  { id: 'c2', name: 'Left out' },
  { id: 'c3', name: 'Planning' },
];
const LIBRARIES = [
  { id: 'd1', name: 'Documents', webUrl: `${SITE.webUrl}/Documents` },
  { id: 'd2', name: 'Left out', webUrl: `${SITE.webUrl}/Out` },
  { id: 'd3', name: 'Photos', webUrl: `${SITE.webUrl}/Photos` },
];

const storeFiles = (): FilesFake =>
  createFilesFake({
    directories: { kb: ['Teams', 'SharePoint sites'], 'kb/Teams': ['Contoso'], 'kb/SharePoint sites': ['Fair'] },
    texts: {
      [TEAM_STATE]: JSON.stringify({ version: 1, source: { kind: 'team', ...TEAM }, lastRun: '2026-12-01T00:00:00Z', channels: { c1: { name: 'General', posts: {} } } }),
      [SITE_STATE]: JSON.stringify({ version: 1, source: { kind: 'site', ...SITE }, lastRun: '2026-12-01T00:00:00Z', drives: { d1: { name: 'Documents', items: {} } } }),
    },
  });

// One full update as the command line builds it, on a day when Microsoft has the first `count` channels and libraries.
const updateOn = async (files: FilesFake, now: string, count: number, more: Partial<UpdateInput> = {}): Promise<ReadonlyArray<string>> => {
  const [channels, drives] = [CHANNELS.slice(0, count), LIBRARIES.slice(0, count)];
  const open: OpenSourcesSeed = { teams: [TEAM], channels: { t1: channels }, sites: [SITE], libraries: { s1: drives } };
  const { runSync, tellNew } = buildDeps(readConfig({ env: {}, interactive: false, timezone: '', machineTimezone: 'UTC' }), {
    files,
    logger: createLoggerFake(),
    reader: createDriveReaderFake({ sites: [SITE], drives }),
    team: createTeamReaderFake({ teams: [TEAM], channels: { t1: channels }, deltaLinks: { c1: 'next', c3: 'next' } }),
    plan: createPlanReaderFake(),
    openSources: createOpenSourcesFake(open),
    wait: async () => new Promise(() => undefined),
    prompt: createPromptFake(),
    clock: createClockFake(now),
  });
  const input: UpdateInput = { command: 'update', driveIds: [], maxBytes: 1000, concurrency: 1, dryRun: false, ...more };
  const ran = await runSync(input);
  await tellNew({ input, ran, hold: async (_, work) => ok(await work()) });
  return ran.ok ? ran.value.flatMap(({ notes }) => notes.failed.map(({ path }) => path)) : ['the run stopped'];
};

const heldIn = (files: FilesFake): ReadonlyArray<ReadonlyArray<string>> => {
  const [team, site] = [JSON.parse(files.written.get(TEAM_STATE) ?? '{}'), JSON.parse(files.written.get(SITE_STATE) ?? '{}')];
  return [Object.keys(team.channels), Object.keys(site.drives)];
};

describe('a new channel and a new library of what the knowledge base holds', () => {
  it('come in with the update after the look, and what was left out before stays out', async () => {
    const files = storeFiles();
    await updateOn(files, '2026-12-01T08:00:00Z', 2);
    await updateOn(files, '2026-12-02T08:00:00Z', 3);
    expect(heldIn(files)).toEqual([['c1'], ['d1']]);

    await updateOn(files, '2026-12-02T09:00:00Z', 3);

    expect(heldIn(files)).toEqual([
      ['c1', 'c3'],
      ['d1', 'd3'],
    ]);
    expect(JSON.parse(files.written.get('kb/.chosen-sources.json') ?? '{}')).toMatchObject({ sources: [], asked: [] });
  });

  it('make no update of other kinds incomplete before the next full one', async () => {
    const files = storeFiles();
    await updateOn(files, '2026-12-01T08:00:00Z', 2);
    await updateOn(files, '2026-12-02T08:00:00Z', 3);

    expect(await updateOn(files, '2026-12-02T08:30:00Z', 3, { scope: { only: ['plan'] } })).toHaveLength(0);
    expect(await updateOn(files, '2026-12-02T08:40:00Z', 3, { scope: { only: ['site'] } })).toHaveLength(0);
    expect(await updateOn(files, '2026-12-02T09:00:00Z', 3)).toHaveLength(0);
    expect(heldIn(files)).toEqual([
      ['c1', 'c3'],
      ['d1', 'd3'],
    ]);
  });
});
