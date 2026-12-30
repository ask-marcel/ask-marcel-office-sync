import type { ChannelPost } from '../../domain/channel-post.ts';
import type { Result } from '../../domain/result.ts';
import type { DriveReaderError } from './drive-reader.ts';

// A team fails the way the rest does: the same Graph client is underneath.
export type TeamReaderError = DriveReaderError;

export type TeamSummary = { readonly id: string; readonly name: string };

export type ChannelSummary = { readonly id: string; readonly name: string };

// What changed in a channel since the cursor, or the whole channel without one. Followed to its end
// before it is handed back, so the cursor that comes with it stands for all of it.
// `cutShort` says that a page came twice: this is a part of it, and no cursor comes with it.
export type PostsDelta = { readonly posts: ReadonlyArray<ChannelPost>; readonly deltaLink?: string; readonly cutShort?: boolean };

// A post that is not there as it is in Teams. `newestReplies`: it has more replies than the library reads, and its text holds only the
// newest ones. `simple`: its conversion took too long, for this reason, and its text is only the plain text.
export type PartOfPost = { readonly text: string; readonly newestReplies?: number; readonly simple?: string };

// Finding the teams and their channels, reading what changed in one, and rendering one post with
// its replies. The rendering is the library's, the way a mail message's is: it converts the Teams
// HTML, flattens the mentions, resolves the attachment links and quotes the replies, and a second
// rendering here would only drift from it.
export type TeamReader = {
  readonly listTeams: () => Promise<Result<ReadonlyArray<TeamSummary>, TeamReaderError>>;
  readonly listChannels: (teamId: string) => Promise<Result<ReadonlyArray<ChannelSummary>, TeamReaderError>>;
  // With no cursor and a day, Graph is asked only for the posts last changed on or after it. A cursor
  // already holds where it stands, so the day is not sent with one.
  readonly postsDelta: (teamId: string, channelId: string, cursor: string | undefined, since?: string) => Promise<Result<PostsDelta, TeamReaderError>>;
  // The moment a post was deleted, or nothing for one that is there. Teams keeps a deleted post and says so.
  readonly postDeleted: (teamId: string, channelId: string, postId: string) => Promise<Result<string | undefined, TeamReaderError>>;
  // A post whose replies were refused is a refused post: it is never handed back without them.
  readonly postMarkdown: (teamId: string, channelId: string, postId: string) => Promise<Result<string | PartOfPost, TeamReaderError>>;
};
