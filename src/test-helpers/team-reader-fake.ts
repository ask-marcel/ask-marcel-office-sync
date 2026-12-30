import type { ChannelPost } from '../domain/channel-post.ts';
import { err, ok } from '../domain/result.ts';
import type { ChannelSummary, TeamReader, TeamReaderError, TeamSummary, PostsDelta } from '../use-cases/ports/team-reader.ts';

export type TeamReaderSeed = {
  readonly teams?: ReadonlyArray<TeamSummary>;
  readonly channels?: Readonly<Record<string, ReadonlyArray<ChannelSummary>>>;
  // What a channel's delta answers with, keyed by channel id, plus the cursor it hands back.
  readonly posts?: Readonly<Record<string, ReadonlyArray<ChannelPost>>>;
  readonly deltaLinks?: Readonly<Record<string, string>>;
  // The channels whose delta gave a page twice, so that it is a part, with no cursor.
  readonly cutShort?: ReadonlyArray<string>;
  // What a channel's delta answers when read on from one cursor, in place of `posts`.
  readonly postsFrom?: Readonly<Record<string, ReadonlyArray<ChannelPost>>>;
  // The rendering of each post, keyed by post id; a post with no rendering here renders as its id.
  readonly markdown?: Readonly<Record<string, string>>;
  readonly failTeams?: TeamReaderError;
  readonly failChannels?: TeamReaderError;
  // The same for one team alone, by its id.
  readonly failChannelsOf?: Readonly<Record<string, TeamReaderError>>;
  readonly failDelta?: TeamReaderError;
  // Only the posts named here fail to render, so one can fail while the rest land beside it.
  readonly failPosts?: ReadonlyArray<string>;
  // The newest replies that the text of a post holds, by post id: the library read no older one.
  readonly newestReplies?: Readonly<Record<string, number>>;
  // The posts that keep only their plain text, and why.
  readonly simple?: Readonly<Record<string, string>>;
  // The moment each deleted post was deleted, and the posts that this question is refused for.
  readonly deleted?: Readonly<Record<string, string>>;
  readonly failDeleted?: Readonly<Record<string, TeamReaderError>>;
};

// `days` is the day each read from the start was asked from, `all` when none: kept beside the calls,
// so a test about the day reads it here and every other test reads the calls as before.
export type TeamReaderFake = TeamReader & { readonly calls: Array<string>; readonly days: Array<string> };

// A read from a cursor is asked from no day: the cursor holds where it stands.
const dayAsked = (channelId: string, cursor: string | undefined, since: string | undefined): ReadonlyArray<string> =>
  cursor === undefined ? [`${channelId}:${since ?? 'all'}`] : [];

const withCursor = (seed: TeamReaderSeed, channelId: string, { deltaLink, posts }: PostsDelta): PostsDelta => {
  if (seed.cutShort?.includes(channelId) === true) return { posts, cutShort: true };
  return deltaLink === undefined ? { posts } : { posts, deltaLink };
};

export const createTeamReaderFake = (seed: TeamReaderSeed = {}): TeamReaderFake => {
  const calls: string[] = [];
  const days: string[] = [];
  return {
    calls,
    days,
    listTeams: async () => {
      calls.push('listTeams');
      return seed.failTeams === undefined ? ok(seed.teams ?? []) : err(seed.failTeams);
    },
    listChannels: async (teamId) => {
      calls.push(`listChannels:${teamId}`);
      const refused = seed.failChannelsOf?.[teamId] ?? seed.failChannels;
      return refused === undefined ? ok(seed.channels?.[teamId] ?? []) : err(refused);
    },
    postsDelta: async (teamId, channelId, cursor, since) => {
      calls.push(`postsDelta:${channelId}:${cursor ?? 'fresh'}`);
      days.push(...dayAsked(channelId, cursor, since));
      if (seed.failDelta !== undefined) return err(seed.failDelta);
      const deltaLink = seed.deltaLinks?.[channelId];
      const posts = (cursor === undefined ? undefined : seed.postsFrom?.[cursor]) ?? seed.posts?.[channelId] ?? [];
      return ok(withCursor(seed, channelId, { posts, ...(deltaLink === undefined ? {} : { deltaLink }) }));
    },
    postDeleted: async (teamId, channelId, postId) => {
      calls.push(`postDeleted:${postId}`);
      const refused = seed.failDeleted?.[postId];
      return refused === undefined ? ok(seed.deleted?.[postId]) : err(refused);
    },
    postMarkdown: async (teamId, channelId, postId) => {
      calls.push(`postMarkdown:${postId}`);
      if ((seed.failPosts ?? []).includes(postId)) return err({ kind: 'permanent', message: `cannot render ${postId}` });
      const why = seed.simple?.[postId];
      if (why !== undefined) return ok({ text: `words of ${postId}`, simple: why });
      const held = seed.newestReplies?.[postId];
      if (held !== undefined) return ok({ text: `### rendered ${postId}`, newestReplies: held });
      return ok(seed.markdown?.[postId] ?? `### rendered ${postId}`);
    },
  };
};
