import type { Chosen, ChosenSource } from './chosen-sources.ts';
import { datedOn, withSource } from './chosen-sources.ts';
import { keyOf } from './new-sources.ts';
import type { JoinedPart, NewSource, NewSources, SeenSource } from './new-sources.ts';
import type { SyncedSource } from './sync-state.ts';

// A new channel of a team that is copied, and a new library of a site that is copied: the person chose that team or that site, so
// the next update copies them with it. What he left out before is not new, and stays out. A notebook of a site is a source of its own.
const JOINS: ReadonlySet<string> = new Set(['channel', 'library']);

type Part = NewSource & Pick<Required<NewSource>, 'parent'>;
const isPart = (source: NewSource): source is Part => JOINS.has(source.kind) && source.parent !== undefined;

// The time is the one of the look at which it joins: a choice that could not be written puts that off.
const joinedOf = ({ kind, id, name, parent }: Part, firstSeen: string): JoinedPart => ({ kind, id, name, parent, firstSeen });

export type Joining = { readonly chosen: Chosen; readonly after: NewSources };

// What the person chose with the new parts in it, and the file with the parts taken out of `new`. Undefined: nothing joins.
// `sites`: the sites of the knowledge base, for the address.
export const joinParts = (chosen: Chosen, sources: NewSources, sites: ReadonlyArray<SyncedSource>): Joining | undefined => {
  const parts = sources.new.filter(isPart);
  if (parts.length === 0) return undefined;
  const entries = parts.map(({ id, name, parent }): ChosenSource => {
    const webUrl = parent.kind === 'site' ? sites.find((site) => site.id === parent.id)?.webUrl : undefined;
    return { kind: parent.kind, id: parent.id, name: parent.name, ...(webUrl !== undefined && { webUrl }), parts: [{ id, name, joined: true }] };
  });
  const dated = datedOn({ sources: entries, asked: [] }, sources.lookedAt.slice(0, 10));
  return {
    chosen: dated.sources.reduce(withSource, chosen),
    after: {
      ...sources,
      new: sources.new.filter((source) => !isPart(source)),
      known: [...sources.known, ...parts.map(({ kind, id, name, parent }) => ({ kind, id, name, parent }))],
      joined: [...sources.joined, ...parts.map((part) => joinedOf(part, sources.lookedAt))],
    },
  };
};

// What a person saw in the list of a team or a site and did not choose. It can be younger than the last look, and no look may take it for
// news then.
export const withLeftOut = (sources: NewSources, parts: ReadonlyArray<SeenSource>): NewSources => {
  const keys = new Set(parts.map(keyOf));
  const isOther = (source: SeenSource): boolean => !keys.has(keyOf(source));
  return { ...sources, new: sources.new.filter(isOther), joined: sources.joined.filter(isOther), known: [...sources.known.filter(isOther), ...parts] };
};
