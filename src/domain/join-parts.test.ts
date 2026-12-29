import { describe, expect, it } from 'bun:test';
import { NOTHING_CHOSEN } from './chosen-sources.ts';
import { joinParts, withLeftOut } from './join-parts.ts';
import { NOTHING_SEEN } from './new-sources.ts';
import type { NewSource } from './new-sources.ts';
import type { SyncedSource } from './sync-state.ts';

const AT = '2026-12-02T08:00:00.000Z';
const TEAM = { kind: 'team' as const, id: 't1', name: 'Sales' };
const siteWith = (id: string, webUrl?: string): SyncedSource => ({ kind: 'site', id, name: 'Fair', lastRun: '', fileCount: 1, ...(webUrl !== undefined && { webUrl }) });
const library = (parent?: NewSource['parent']): NewSource => ({ kind: 'library', id: 'd1', name: 'Photos', firstSeen: AT, ...(parent !== undefined && { parent }) });
const seen = (...found: ReadonlyArray<NewSource>): typeof NOTHING_SEEN => ({ ...NOTHING_SEEN, lookedAt: AT, new: found });

describe('a new part of what the knowledge base holds', () => {
  it('of a site is chosen with the address of that site', () => {
    const [url, part] = ['https://contoso.sharepoint.com/sites/fair', library({ kind: 'site', id: 's1', name: 'Fair' })];
    const joined = joinParts(NOTHING_CHOSEN, seen(part), [siteWith('s0', 'https://contoso.sharepoint.com/sites/other'), siteWith('s1', url)]);

    expect(joined?.chosen).toStrictEqual({
      sources: [{ kind: 'site', id: 's1', name: 'Fair', webUrl: url, parts: [{ id: 'd1', name: 'Photos', joined: true }], since: '2026-12-02' }],
      asked: [],
    });
  });

  it('has no address when the knowledge base has none, or when it is of a team', () => {
    const channel: NewSource = { kind: 'channel', id: 'c1', name: 'Reviews', parent: TEAM, firstSeen: AT };
    const joined = joinParts(NOTHING_CHOSEN, seen(library({ kind: 'site', id: 's1', name: 'Fair' }), channel), [siteWith('t1', 'https://contoso.sharepoint.com/sites/other')]);

    expect(joined?.chosen.sources.map((source) => Object.keys(source).includes('webUrl'))).toEqual([false, false]);
    expect(joined?.after.new).toHaveLength(0);
  });

  it('is nothing when no parent is known, or when only a plan is new', () => {
    const plan: NewSource = { kind: 'plan', id: 'p1', name: 'Launch', parent: TEAM, firstSeen: AT };

    expect(joinParts(NOTHING_CHOSEN, seen(library(), plan), [])).toBeUndefined();
  });
});

describe('a part that the person saw and did not choose', () => {
  it('is known one time and no longer new, and the rest stays', () => {
    const parent = { kind: 'site' as const, id: 's1', name: 'Fair' };
    const [one, other] = [
      { kind: 'library' as const, id: 'd1', name: 'Photos', parent },
      { kind: 'library' as const, id: 'd2', name: 'Plans', parent },
    ];
    const before = { ...NOTHING_SEEN, new: [one, other].map((part) => ({ ...part, firstSeen: '' })), known: [one, other] };

    expect(withLeftOut(before, [one])).toEqual({ ...NOTHING_SEEN, new: [{ ...other, firstSeen: '' }], known: [other, one] });
  });
});
