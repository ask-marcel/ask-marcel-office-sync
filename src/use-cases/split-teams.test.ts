import { describe, expect, it } from 'bun:test';
import { NOTHING_CHOSEN } from '../domain/chosen-sources.ts';
import type { Chosen } from '../domain/chosen-sources.ts';
import { err, ok } from '../domain/result.ts';
import { emptyTeamState, parseTeamState, serializeTeamState } from '../domain/team-state.ts';
import type { ChannelState } from '../domain/team-state.ts';
import { parseJson } from '../domain/utilities/parse-json.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createTeamReaderFake } from '../test-helpers/team-reader-fake.ts';
import type { TeamReaderFake } from '../test-helpers/team-reader-fake.ts';
import type { ChosenStore } from './chosen-store.ts';
import { createSplitTeams } from './split-teams.ts';

const STATE = 'kb/Teams/Leads/.sync-state.json';

const channel = (name: string, ...files: ReadonlyArray<string>): ChannelState => ({
  name,
  deltaLink: 'cursor',
  posts: Object.fromEntries(files.map((file) => [`post of ${file}`, { file, lastModified: 't', title: file }])),
});

const NOTES = {
  own: ['kb/Teams/Leads/General/Launch.md', '---\nteam_id: team-1\n---\n'],
  other: ['kb/Teams/Leads/Sales/Offer.md', '---\nteam_id: team-2\n---\n'],
  blank: ['kb/Teams/Leads/Sales/Blank.md', 'words of a person'],
} as const;

// The record of version 0.3.0: the first team with a channel of its own, one of the other team, and one without a post in each.
const CHANNELS = {
  c1: channel('General', NOTES.own[0]),
  c2: channel('Sales', 'kb/Teams/Leads/Sales/Gone.md', NOTES.blank[0], NOTES.other[0]),
  c3: channel('Quiet'),
  c4: channel('Silent'),
};

const diskOf = (channels: Readonly<Record<string, ChannelState>>): FilesFake =>
  createFilesFake({
    directories: { 'kb/Teams': ['Leads'] },
    texts: Object.fromEntries([...Object.values(NOTES), [STATE, serializeTeamState({ ...emptyTeamState('team-1', 'Leads'), lastRun: 't0', channels })]]),
  });

const teamsOf = (over: Parameters<typeof createTeamReaderFake>[0] = {}): TeamReaderFake =>
  createTeamReaderFake({
    channels: {
      'team-1': [
        { id: 'c1', name: 'General' },
        { id: 'c3', name: 'Quiet' },
      ],
    },
    ...over,
  });

const storeOf = (over: Partial<ChosenStore> = {}): ChosenStore & { readonly held: () => Chosen } => {
  let held = NOTHING_CHOSEN;
  return {
    held: () => held,
    load: async () => ok(held),
    save: async (chosen) => {
      held = chosen;
      return ok(undefined);
    },
    ...over,
  };
};

const channelsIn = (disk: FilesFake): ReadonlyArray<string> => {
  const parsed = parseJson(disk.written.get(STATE) ?? '');
  const state = parsed.ok ? parseTeamState(parsed.value) : parsed;
  return state.ok ? Object.keys(state.value.channels) : ['no state'];
};

const OTHER = {
  kind: 'team',
  id: 'team-2',
  name: 'Leads',
  parts: [
    { id: 'c2', name: 'Sales' },
    { id: 'c4', name: 'Silent' },
  ],
};

describe('a team folder that version 0.3.0 mixed with another team of its name', () => {
  it('keeps the channels of the first, and the other team is chosen with its own', async () => {
    const [disk, chosen] = [diskOf(CHANNELS), storeOf()];
    const done = await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams: teamsOf() })();

    expect(channelsIn(disk)).toEqual(['c1', 'c3']);
    expect(chosen.held().sources).toEqual([expect.objectContaining(OTHER)]);
    const line =
      'Teams/Leads held the channels of two teams with one name. These are of the other team and are read again into a folder of its own: Sales, Silent. ' +
      'The notes that they have in Teams/Leads stay there, and nothing new comes to them.';
    expect(done).toEqual(ok([{ id: 'team-1', source: { kind: 'team', id: 'team-1', name: 'Leads' }, line }]));
    expect(Object.values(NOTES).filter(([path, text]) => disk.written.get(path) !== text)).toHaveLength(0);
    expect([disk.moves, disk.written.get(STATE)?.includes('"lastRun": "t0"')]).toEqual([[], true]);

    expect(await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams: teamsOf() })()).toEqual(ok([]));
  });

  it('is found again in a copy that was moved since', async () => {
    const [disk, chosen] = [diskOf({ c1: channel('General', NOTES.own[0]), c2: channel('Sales', 'old/Teams/Leads/Sales/Offer.md') }), storeOf()];
    await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams: teamsOf() })();
    expect(channelsIn(disk)).toEqual(['c1']);
  });

  it('waits for a later run when Microsoft does not say whose a channel without a post is', async () => {
    const kinds = ['transient', 'throttled', 'auth'] as const;
    const [disk, chosen] = [diskOf(CHANNELS), storeOf()];
    const line = 'Teams/Leads holds the channels of two teams with one name. Microsoft did not give the list of the channels, so the two are separated in a later run.';
    for (const kind of kinds) {
      const teams = teamsOf({ failChannels: { kind, message: 'busy' } });
      expect(await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams })()).toEqual(ok([{ id: 'team-1', source: { kind: 'team', id: 'team-1', name: 'Leads' }, line }]));
    }
    expect([channelsIn(disk), chosen.held()]).toEqual([['c1', 'c2', 'c3', 'c4'], NOTHING_CHOSEN]);

    // A post in each channel is not enough: a person can have changed the id in it.
    const full = diskOf({ c1: CHANNELS.c1, c2: CHANNELS.c2 });
    await createSplitTeams({ files: full, kbRoot: 'kb', chosen, teams: teamsOf({ failChannels: { kind: 'transient', message: 'busy' } }) })();
    expect(channelsIn(full)).toEqual(['c1', 'c2']);
  });

  it('does not wait for a first team that is deleted, and names the channels that nobody can tell', async () => {
    for (const status of [403, 404]) {
      const [disk, chosen] = [diskOf(CHANNELS), storeOf()];
      const teams = teamsOf({ failChannels: { kind: 'permanent', status, message: 'no such team' } });
      const done = await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams })();
      expect(channelsIn(disk)).toEqual(['c1', 'c3', 'c4']);
      expect(chosen.held().sources).toEqual([expect.objectContaining({ id: 'team-2', parts: [{ id: 'c2', name: 'Sales' }] })]);
      expect(done.ok ? done.value[0]?.line : '').toEndWith('nothing new comes to them. Nothing says which team these are of, so they stay with the first one: Quiet, Silent.');
    }
  });
});

describe('a word that somebody wrote behind `team_id:` in a note', () => {
  const EDITED = 'kb/Teams/Leads/General/Launch.md';
  const edited = (channels: Readonly<Record<string, ChannelState>>): FilesFake => {
    const disk = diskOf(channels);
    disk.written.set(EDITED, '---\nteam_id: my own word\n---\n');
    return disk;
  };
  const NO_TEAM = { kind: 'permanent', status: 404, message: 'no such team' } as const;

  it('does not take the channel from its team, chooses no team, and has nothing to say', async () => {
    const [disk, chosen, teams] = [edited({ c1: CHANNELS.c1, c3: CHANNELS.c3 }), storeOf(), teamsOf()];

    const done = await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams })();

    expect(done).toEqual(ok([]));
    expect([channelsIn(disk), chosen.held(), teams.calls]).toEqual([['c1', 'c3'], NOTHING_CHOSEN, ['listChannels:team-1']]);
  });

  it('chooses no team that Microsoft does not know for a channel that is deleted', async () => {
    const [disk, chosen] = [edited({ c1: CHANNELS.c1, c3: CHANNELS.c3, c4: CHANNELS.c4 }), storeOf()];
    const teams = teamsOf({ channels: { 'team-1': [{ id: 'c3', name: 'Quiet' }] }, failChannelsOf: { 'my own word': NO_TEAM } });

    expect(await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams })()).toEqual(ok([]));
    expect([channelsIn(disk), chosen.held()]).toEqual([['c1', 'c3', 'c4'], NOTHING_CHOSEN]);
  });

  it('does not hold back the split from a real second team, whose silent channels go to that one', async () => {
    const [disk, chosen] = [edited(CHANNELS), storeOf()];
    const teams = teamsOf({ channels: { 'team-1': [{ id: 'c3', name: 'Quiet' }] }, failChannelsOf: { 'my own word': NO_TEAM } });

    await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams })();

    expect(channelsIn(disk)).toEqual(['c1', 'c3']);
    expect(chosen.held().sources).toEqual([expect.objectContaining(OTHER)]);
  });

  const word = (path: string): readonly [string, string] => [path, '---\nteam_id: my own word\n---\n'];

  it('loses against another note of the channel that names the first team, also when Microsoft does not know that team any more', async () => {
    const [disk, chosen] = [diskOf({ c1: channel('General', EDITED, 'kb/Teams/Leads/General/Other.md'), c2: CHANNELS.c2 }), storeOf()];
    disk.written.set(...word(EDITED));
    disk.written.set('kb/Teams/Leads/General/Other.md', '---\nteam_id: team-1\n---\n');

    await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams: teamsOf({ failChannels: NO_TEAM }) })();

    expect(channelsIn(disk)).toEqual(['c1']);
    expect(chosen.held().sources.map(({ id }) => id)).toEqual(['team-2']);
  });

  it('does not keep a channel of the second team with the first, whichever of its notes it is in', async () => {
    const sales = ['A', 'B', 'C'].map((name) => `kb/Teams/Leads/Sales/${name}.md`);
    const outcomes: unknown[] = [];
    const gone = { failChannelsOf: { 'team-1': NO_TEAM, 'my own word': NO_TEAM } };
    for (const [over, words] of [
      [{}, 1],
      [{ failChannelsOf: { 'my own word': NO_TEAM } }, 1],
      [gone, 1],
      [gone, 2],
    ] as const) {
      const [disk, chosen] = [diskOf({ c1: CHANNELS.c1, c2: channel('Sales', ...sales) }), storeOf()];
      for (const path of sales) disk.written.set(path, '---\nteam_id: team-2\n---\n');
      for (const path of sales.slice(0, words)) disk.written.set(...word(path));
      await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams: teamsOf(over) })();
      outcomes.push([channelsIn(disk), chosen.held().sources.map(({ id }) => id)]);
    }
    expect(outcomes).toEqual(Array.from({ length: 4 }, () => [['c1'], ['team-2']]));
  });

  const SOLD = 'kb/Teams/Leads/Sales/A.md';
  it('waits when the first team is deleted and Microsoft does not say now which of two names is a team', async () => {
    const [disk, chosen] = [diskOf({ c1: CHANNELS.c1, c2: channel('Sales', SOLD, 'kb/Teams/Leads/Sales/Other.md') }), storeOf()];
    disk.written.set(...word(SOLD));
    disk.written.set('kb/Teams/Leads/Sales/Other.md', '---\nteam_id: team-2\n---\n');
    const busy = { kind: 'transient', message: 'busy' } as const;

    const done = await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams: teamsOf({ failChannelsOf: { 'team-1': NO_TEAM, 'my own word': busy } }) })();

    expect(done.ok ? done.value.map(({ line }) => line) : []).toEqual([expect.stringContaining('separated in a later run')]);
    expect(channelsIn(disk)).toEqual(['c1', 'c2']);
    expect(chosen.held().sources).toStrictEqual([]);
  });

  it('stays with the first team, which is deleted, when no name in its notes is a team', async () => {
    const [disk, chosen] = [diskOf({ c1: CHANNELS.c1, c2: channel('Sales', SOLD, 'kb/Teams/Leads/Sales/Other.md') }), storeOf()];
    disk.written.set(...word(SOLD));
    disk.written.set('kb/Teams/Leads/Sales/Other.md', '---\nteam_id: another word\n---\n');

    await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams: teamsOf({ failChannels: NO_TEAM }) })();

    expect(channelsIn(disk)).toEqual(['c1', 'c2']);
    expect(chosen.held().sources).toStrictEqual([]);
  });

  it('leaves a deleted channel with the first team when its own notes name that team', async () => {
    const [disk, chosen] = [diskOf(CHANNELS), storeOf()];

    await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams: teamsOf({ channels: { 'team-1': [{ id: 'c3', name: 'Quiet' }] } }) })();

    expect(channelsIn(disk)).toEqual(['c1', 'c3']);
    expect(chosen.held().sources).toEqual([expect.objectContaining(OTHER)]);
  });

  it('waits when Microsoft does not say now whether there is such a team, and takes a team that gives no access as one', async () => {
    const outcomes: unknown[] = [];
    for (const refused of [{ kind: 'throttled', message: 'busy' } as const, { ...NO_TEAM, status: 403 }]) {
      const disk = diskOf(CHANNELS);
      const done = await createSplitTeams({ files: disk, kbRoot: 'kb', chosen: storeOf(), teams: teamsOf({ failChannelsOf: { 'team-2': refused } }) })();
      outcomes.push([channelsIn(disk), done.ok && done.value[0]?.line.includes('separated in a later run')]);
    }
    expect(outcomes).toEqual([
      [['c1', 'c2', 'c3', 'c4'], true],
      [['c1', 'c3'], false],
    ]);
  });
});

describe('a team folder of one team', () => {
  it('stays as it is, and Microsoft is not asked', async () => {
    const [disk, teams, chosen] = [diskOf({ c1: CHANNELS.c1, c3: CHANNELS.c3, c4: CHANNELS.c4 }), teamsOf(), storeOf()];
    expect(await createSplitTeams({ files: disk, kbRoot: 'kb', chosen, teams })()).toEqual(ok([]));
    expect([teams.calls, chosen.held(), channelsIn(disk)]).toEqual([[], NOTHING_CHOSEN, ['c1', 'c3', 'c4']]);
  });

  it('is left to its sync when its record cannot be read, and a copy without a team has nothing to split', async () => {
    const broken = createFilesFake({ directories: { 'kb/Teams': ['Leads', 'Empty'] }, texts: { [STATE]: '{' } });
    const none = createFilesFake();
    for (const files of [broken, none]) expect(await createSplitTeams({ files, kbRoot: 'kb', chosen: storeOf(), teams: teamsOf() })()).toEqual(ok([]));
  });
});

describe('a split that the disk refuses', () => {
  const REFUSED = err({ step: 'saveChosen', cause: 'write-failed', message: 'disk full' });

  it('changes no record before the choice is kept', async () => {
    for (const over of [{ load: async () => REFUSED }, { save: async () => REFUSED }]) {
      const disk = diskOf(CHANNELS);
      expect(await createSplitTeams({ files: disk, kbRoot: 'kb', chosen: storeOf(over), teams: teamsOf() })()).toEqual(REFUSED);
      expect(channelsIn(disk)).toEqual(['c1', 'c2', 'c3', 'c4']);
    }
  });

  it('is named when the record will not write', async () => {
    const files: FilesFake = { ...diskOf(CHANNELS), writeText: async (path) => err({ kind: 'write-failed', path, message: 'disk full' }) };
    const done = await createSplitTeams({ files, kbRoot: 'kb', chosen: storeOf(), teams: teamsOf() })();
    expect(done).toEqual(err({ step: 'splitTeam', cause: 'write-failed', message: `${STATE} will not write: disk full` }));
  });
});
