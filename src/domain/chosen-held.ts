import type { Asked, Chosen, ChosenSource } from './chosen-sources.ts';
import type { SourceKind } from './sync-state.ts';

type Held = { readonly kind: string; readonly id: string };

// The kinds whose parts have an id of their own.
const PART_KIND: Partial<Record<SourceKind, string>> = { team: 'channel', site: 'library' };

const keysOf = ({ kind, id, parts = [] }: ChosenSource): ReadonlyArray<Held> => {
  const partKind = PART_KIND[kind];
  return [{ kind, id }, ...(partKind === undefined ? [] : parts.map((part) => ({ kind: partKind, id: part.id })))];
};

// A source that is named on the command line and not found yet. `every` holds a list of kinds, so it names no source.
const namedIn = ({ ask }: Asked): ReadonlyArray<string> => Object.values(ask).filter((value) => typeof value === 'string');

// What a person chose and the knowledge base does not hold yet, as the sources by kind and id, and the addresses of the sites.
export const chosenHeld = ({ sources, asked }: Chosen): { readonly keys: ReadonlyArray<Held>; readonly siteUrls: ReadonlyArray<string> } => {
  const named = asked.flatMap((one) => namedIn(one).map((id) => ({ kind: one.kind, id })));
  const sites = sources.flatMap(({ kind, webUrl }) => (kind === 'site' && webUrl !== undefined ? [webUrl] : []));
  return { keys: [...sources.flatMap(keysOf), ...named], siteUrls: [...sites, ...named.flatMap(({ kind, id }) => (kind === 'site' ? [id] : []))] };
};
