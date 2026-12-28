import type { LabelNames } from './planner.ts';

// What a plan calls the people on its cards and its labels, as the last read that answered said. A card
// holds a person by id and a label by key, so a read refused later is answered from here. `asked`: the day on which Microsoft last
// answered for each person, also for one that it no longer has, who is not in `people`.
export type PlanNames = {
  readonly asked?: Readonly<Record<string, string>>;
  readonly people: Readonly<Record<string, string>>;
  readonly labels?: Readonly<Record<string, string>>;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const textsOf = (raw: Record<string, unknown>): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));

export const parsePlanNames = (raw: unknown): PlanNames | undefined => {
  if (!isRecord(raw)) return undefined;
  const { people, labels, asked } = raw;
  return { ...(isRecord(asked) ? { asked: textsOf(asked) } : {}), people: isRecord(people) ? textsOf(people) : {}, ...(isRecord(labels) ? { labels: textsOf(labels) } : {}) };
};

// Maps, because the ids and the keys come from Graph.
export const peopleHeld = (names: PlanNames | undefined): ReadonlyMap<string, string> => new Map(Object.entries(names?.people ?? {}));

export const labelsHeld = (names: PlanNames | undefined): LabelNames | undefined => (names?.labels === undefined ? undefined : new Map(Object.entries(names.labels)));

const inOrder = (texts: ReadonlyMap<string, string>): Readonly<Record<string, string>> => Object.fromEntries([...texts].toSorted(([left], [right]) => (left < right ? -1 : 1)));

export const planNames = (people: ReadonlyMap<string, string>, labels: LabelNames | undefined, asked: ReadonlyMap<string, string> = new Map()): PlanNames => ({
  ...(asked.size === 0 ? {} : { asked: inOrder(asked) }),
  people: inOrder(people),
  ...(labels === undefined ? {} : { labels: Object.fromEntries(labels) }),
});
