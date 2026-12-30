export type MailQueue = {
  // What this run found, the oldest first.
  readonly found: ReadonlyArray<string>;
  // What an earlier run queued and did not reach, or was stopped in.
  readonly held: ReadonlyArray<string>;
  // What failed before.
  readonly failed: ReadonlyArray<string>;
};

// The conversations of a run in their turn: what is new comes first, so an old one that never ends keeps no new mail from the
// copy. One that was slow before comes after all the others, also when it is new: it can take the rest of the time.
export const inQueueOrder = ({ found, held, failed }: MailQueue, isSlow: (threadId: string) => boolean): ReadonlyArray<string> => {
  const before = new Set(held);
  const all = [...new Set([...found.filter((threadId) => !before.has(threadId)), ...held, ...failed])];
  return [...all.filter((threadId) => !isSlow(threadId)), ...all.filter(isSlow)];
};
