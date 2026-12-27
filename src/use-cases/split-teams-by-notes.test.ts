import { describe, expect, it } from 'bun:test';
import { NOTHING_CHOSEN } from '../domain/chosen-sources.ts';
import type { Chosen } from '../domain/chosen-sources.ts';
import { ok } from '../domain/result.ts';
import { emptyTeamState, serializeTeamState } from '../domain/team-state.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createTeamReaderFake } from '../test-helpers/team-reader-fake.ts';
import { createSplitTeams } from './split-teams.ts';

const STATE = 'kb/Teams/Leads/.sync-state.json';
const GONE = { kind: 'permanent', status: 404, message: 'no such team' } as const;
const BUSY = { kind: 'transient', message: 'busy' } as const;

type Teams = Parameters<typeof createTeamReaderFake>[0];

// The channel Sales has one note for each of `named`, and the record has it under `from`.
const split = async (
  named: ReadonlyArray<string>,
  teams: Teams,
  from = 'kb/Teams/Leads'
): Promise<{ chosen: ReadonlyArray<string>; keepsSales: boolean; calls: ReadonlyArray<string> }> => {
  const posts = Object.fromEntries(named.map((_, at) => [`p${at}`, { file: `${from}/Sales/${at}.md`, lastModified: 't', title: 'x' }]));
  const state = { ...emptyTeamState('team-1', 'Leads'), channels: { c2: { name: 'Sales', deltaLink: 'cursor', posts } } };
  const files = createFilesFake({
    directories: { 'kb/Teams': ['Leads'] },
    texts: { [STATE]: serializeTeamState(state), ...Object.fromEntries(named.map((id, at) => [`kb/Teams/Leads/Sales/${at}.md`, `---\nteam_id: ${id}\n---\n`])) },
  });
  const reader = createTeamReaderFake(teams);
  let held: Chosen = NOTHING_CHOSEN;
  const save = async (next: Chosen): Promise<ReturnType<typeof ok<void>>> => {
    held = next;
    return ok(undefined);
  };
  await createSplitTeams({ files, kbRoot: 'kb', chosen: { load: async () => ok(held), save }, teams: reader })();
  return { chosen: held.sources.map(({ id }) => id), keepsSales: files.written.get(STATE)?.includes('"Sales"') === true, calls: reader.calls };
};

describe('whose a channel is, by its notes, when the first team is deleted', () => {
  it('is the first team when one note names it, also when more notes name another', async () => {
    expect(await split(['team-2', 'team-2', 'team-1'], { failChannelsOf: { 'team-1': GONE } })).toMatchObject({ chosen: [], keepsSales: true });
  });

  it('is the only team that they name, and Microsoft is not asked whether there is one', async () => {
    const done = await split(['team-2'], { failChannelsOf: { 'team-1': GONE, 'team-2': BUSY } });

    expect(done).toEqual({ chosen: ['team-2'], keepsSales: false, calls: ['listChannels:team-1'] });
  });

  it('is found in a copy that was moved out of a folder with the same two names', async () => {
    expect(await split(['team-2'], { failChannelsOf: { 'team-1': GONE } }, 'old/Teams/Leads/kb/Teams/Leads')).toMatchObject({ chosen: ['team-2'], keepsSales: false });
  });
});
