import { describe, expect, it } from 'bun:test';
import { chosenHeld } from './chosen-held.ts';

const item = (id: string): { readonly id: string; readonly name: string } => ({ id, name: `Name of ${id}` });
const FAIR = 'https://contoso.sharepoint.com/sites/fair';

describe('what the person chose and the knowledge base does not hold yet', () => {
  it('is the source, and the channels of a team and the libraries of a site', () => {
    const chosen = chosenHeld({
      sources: [
        { kind: 'team', ...item('t1'), parts: [item('c1'), item('c2')] },
        { kind: 'site', ...item('s1'), webUrl: FAIR, parts: [item('d1')] },
        { kind: 'site', ...item('s2') },
        { kind: 'team', ...item('t2') },
        // The parts of another kind have no name of a kind.
        { kind: 'group', ...item('g1'), webUrl: 'https://contoso.sharepoint.com/sites/other', parts: [item('x1')] },
      ],
      asked: [],
    });

    expect(chosen.keys.map(({ kind, id }) => `${kind}:${id}`)).toEqual(['team:t1', 'channel:c1', 'channel:c2', 'site:s1', 'library:d1', 'site:s2', 'team:t2', 'group:g1']);
    expect(chosen.siteUrls).toEqual([FAIR]);
  });

  it('is a source that is asked for by its id or its address, and no source of a list of kinds or of a switch', () => {
    const chosen = chosenHeld({
      sources: [],
      asked: [
        { kind: 'team', name: 'Budget', ask: { teamId: 't3' } },
        { kind: 'site', name: FAIR, ask: { siteUrl: FAIR, allLibraries: true } },
        { kind: 'plan', name: 'every plan', ask: { every: ['plans'] } },
      ],
    });

    expect(chosen).toEqual({
      keys: [
        { kind: 'team', id: 't3' },
        { kind: 'site', id: FAIR },
      ],
      siteUrls: [FAIR],
    });
  });
});
