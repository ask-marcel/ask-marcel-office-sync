import type { ChannelPost } from '../domain/channel-post.ts';
import type { SimpleMark } from '../domain/mail-state.ts';
import type { ReportEntry } from '../domain/report.ts';
import { dayOfRun } from '../domain/retry-policy.ts';
import { simplePosts, withSimple } from '../domain/team-state.ts';
import type { PostRecord, TeamState } from '../domain/team-state.ts';
import type { Clock } from './ports/clock.ts';
import { isDueAgain } from './read-messages.ts';

// A post whose conversion took too long has only its plain text in its note. It is named, and tried again after a week or with a new
// version of the library, as a message is.
export type SimplePostsDeps = { readonly clock: Clock; readonly library?: string };

export const simpleMark = ({ clock, library = '' }: SimplePostsDeps): SimpleMark => ({ count: 1, day: dayOfRun(clock.nowIso()), library });

export const simpleEntry = (name: string, why: string): ReportEntry => ({ path: name, reason: `only the plain text is kept: ${why}. It is tried again after a week` });

export const dueSimple = ({ clock, library = '' }: SimplePostsDeps, state: TeamState, channelId: string): ReadonlyArray<string> =>
  simplePosts(state, channelId, (mark) => isDueAgain(mark, clock.nowIso(), library));

// The try of a post that nothing changed since. When it brings nothing better, the note stays as it is.
export const isTriedAgain = (before: PostRecord | undefined, post: ChannelPost): boolean => before?.simple !== undefined && before.lastModified === post.lastModified;

export const stillSimple = (deps: SimplePostsDeps, state: TeamState, channelId: string, ids: ReadonlyArray<string>): TeamState =>
  withSimple(state, channelId, ids, simpleMark(deps));
