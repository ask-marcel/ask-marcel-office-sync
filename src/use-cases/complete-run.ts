import type { SourceRun } from './sync-site.ts';

// A source says itself that Microsoft gave everything of it, and nothing says it for the source: `isAllRead` is what the source
// knows of its lists, and `owed` are the items and the parts that were refused and that a later run asks for again. What the source does not say counts as not read.
export const withComplete = (run: SourceRun, isAllRead: boolean, owed: Readonly<Record<string, unknown>> = {}): SourceRun =>
  isAllRead && Object.keys(owed).length === 0 ? { ...run, isComplete: true } : run;
