import { describe, expect, it } from 'bun:test';
import type { ChannelPost } from '../domain/channel-post.ts';
import { parseTeamState } from '../domain/team-state.ts';
import type { PostRecord, TeamState } from '../domain/team-state.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { createTeamReaderFake } from '../test-helpers/team-reader-fake.ts';
import type { TeamReaderSeed } from '../test-helpers/team-reader-fake.ts';
import type { SourceRun } from './sync-site.ts';
import { createSyncTeam } from './sync-team.ts';

const CHANNEL = { id: 'c1', name: 'General' };
const ROOT = 'kb/Teams/Contoso';
const MODIFIED = '2026-12-01T09:00:00Z';
const WHY = 'the conversion took longer than 60 s';

const POST: ChannelPost = { id: 'p1', subject: 'Report', author: 'Jane Doe', created: MODIFIED, lastModified: MODIFIED, deleted: false, webUrl: '', preview: '' };

type Ran = { readonly run: SourceRun; readonly state: TeamState; readonly record: PostRecord | undefined; readonly calls: ReadonlyArray<string> };

const start = (): { readonly files: FilesFake; readonly on: (day: string, seed: TeamReaderSeed, library?: string) => Promise<Ran> } => {
  const files = createFilesFake();
  const on = async (day: string, seed: TeamReaderSeed, library = '1.0.0'): Promise<Ran> => {
    const reader = createTeamReaderFake({ posts: { c1: [POST] }, postsFrom: { d1: [] }, deltaLinks: { c1: 'd1' }, ...seed });
    const clock = createClockFake(`${day}T10:00:00.000Z`);
    const sync = createSyncTeam({ reader, files, clock, logger: createLoggerFake(), progress: createProgressFake(), kbRoot: 'kb', timezone: 'UTC', library });
    const run = await sync({ team: { id: 't1', name: 'Contoso' }, channels: [CHANNEL], dryRun: false, concurrency: 1 });
    const text = await files.readText(`${ROOT}/.sync-state.json`);
    const state = parseTeamState(JSON.parse(text.ok ? text.value : '{}'));
    if (!run.ok || !state.ok) throw new Error('the run failed');
    return { run: run.value, state: state.value, record: state.value.channels['c1']?.posts['p1'], calls: reader.calls };
  };
  return { files, on };
};

const noteOf = async (files: FilesFake, ran: Ran): Promise<string> => {
  const read = await files.readText(ran.record?.file ?? '');
  return read.ok ? read.value : '';
};

const SLOW = { simple: { p1: WHY } };
const [QUIET, WHOLE] = [['postsDelta:c1:d1'], ['postsDelta:c1:d1', 'postsDelta:c1:fresh', 'postMarkdown:p1']];

describe('a post of a team that has only its plain text', () => {
  it('is named, and is left alone for a week', async () => {
    const { on } = start();
    const first = await on('2026-12-02', SLOW);

    expect(first.run.notes.skipped).toStrictEqual([{ path: 'General/Report', reason: `only the plain text is kept: ${WHY}. It is tried again after a week` }]);
    expect(first.run.summary).toMatchObject({ converted: 1, skipped: 1, failed: 0 });
    expect(first.record?.simple).toStrictEqual({ count: 1, day: '2026-12-02', library: '1.0.0' });
    expect((await on('2026-12-08', SLOW)).calls).toStrictEqual(QUIET);
  });

  it('is tried again after a week, and gets its full text', async () => {
    const { files, on } = start();
    await on('2026-12-02', SLOW);
    const later = await on('2026-12-09', {});

    expect(later.calls).toStrictEqual(WHOLE);
    expect([later.record?.simple, later.run.notes.skipped]).toStrictEqual([undefined, []]);
    expect(await noteOf(files, later)).toContain('### rendered p1');
    expect((await on('2026-12-20', {})).calls).toStrictEqual(QUIET);
  });

  it('is tried again at once with a new version of the library', async () => {
    const { on } = start();
    await on('2026-12-02', SLOW);

    expect((await on('2026-12-03', {}, '1.1.0')).calls).toStrictEqual(WHOLE);
  });

  it.each([
    ['its conversion takes too long again', SLOW],
    ['it cannot be read', { failPosts: ['p1'] }],
  ])('keeps its note and waits one more week when %s', async (_case, seed: TeamReaderSeed) => {
    const { files, on } = start();
    const first = await on('2026-12-02', SLOW);
    const before = await noteOf(files, first);
    const again = await on('2026-12-09', seed);

    expect(again.calls).toStrictEqual(WHOLE);
    expect(await noteOf(files, again)).toBe(before);
    expect(again.record).toStrictEqual({ ...first.record, simple: { count: 1, day: '2026-12-09', library: '1.0.0' } } as PostRecord);
    expect(again.run.notes).toMatchObject({ skipped: [{ path: 'General/Report' }], failed: [] });
    expect([again.run.summary.failed, again.state.retry]).toStrictEqual([0, undefined]);
    expect((await on('2026-12-10', seed)).calls).toStrictEqual(QUIET);
  });

  it.each([
    ['no longer names it', { posts: { c1: [] } }],
    ['is refused', { posts: { c1: [] }, cutShort: ['c1'] }],
  ])('is not asked for in each run when a read of the whole channel %s', async (_case, seed: TeamReaderSeed) => {
    const { on } = start();
    await on('2026-12-02', SLOW);
    const again = await on('2026-12-09', seed);

    expect(again.calls.slice(0, 2)).toStrictEqual(WHOLE.slice(0, 2));
    expect(again.record?.simple?.day).toBe('2026-12-09');
    expect((await on('2026-12-10', {})).calls).toStrictEqual(QUIET);
  });

  it('gets the text of a new version as any other post does', async () => {
    const { files, on } = start();
    await on('2026-12-02', SLOW);
    const changed = await on('2026-12-03', { postsFrom: { d1: [{ ...POST, lastModified: '2026-12-03T08:00:00Z' }] } });

    expect([changed.record?.lastModified, changed.record?.simple]).toStrictEqual(['2026-12-03T08:00:00Z', undefined]);
    expect(await noteOf(files, changed)).toContain('### rendered p1');
  });
});
