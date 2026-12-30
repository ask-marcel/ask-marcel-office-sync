// The three reasons of an item that failed at nothing: its time in this run was over, and the next run goes on with it by itself.
// Programs that read the problem file must tell them from a fault, so the row says it too (`isWaiting`).

// A conversation, a thread or a folder that the end of the time left without a look at it.
export const TIME_OVER = 'not read yet, because the time of its source in this run was over: the next run goes on';

// A file of a conversation that had its time. It starts with the kind of an error that passes.
export const FILE_WAITS_MESSAGE = 'the time of its conversation in this run was over, and the next run goes on with its files';
export const FILE_WAITS = `throttled: ${FILE_WAITS_MESSAGE}`;

const UNFINISHED = 'and its note is not written yet, because its time in this run was over: the next run goes on from there';

// How a run names a conversation that it did not read to its end.
export const unfinishedReason = (read: number, total: number): string => `${read} of ${total} messages are read, ${UNFINISHED}`;

export const isWaiting = (reason: string): boolean => reason === TIME_OVER || reason === FILE_WAITS || reason.endsWith(UNFINISHED);
