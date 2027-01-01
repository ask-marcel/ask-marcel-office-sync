import { LEFT_OUT_FILE, LEFT_OUT_UNKNOWN, parseLeftOut, serializeLeftOut } from '../domain/left-out-mail.ts';
import type { LeftOutEntry, LeftOutRule } from '../domain/left-out-mail.ts';
import type { ReportEntry } from '../domain/report.ts';
import type { Result } from '../domain/result.ts';
import { err, ok } from '../domain/result.ts';
import type { Files } from './ports/files.ts';
import type { Logger } from './ports/logger.ts';
import type { StepError } from './ports/step-error.ts';

export type LeftOutStore = {
  readonly load: () => Promise<Result<ReadonlyArray<LeftOutEntry>, StepError>>;
  readonly save: (entries: ReadonlyArray<LeftOutEntry>) => Promise<Result<void, StepError>>;
};

const WAY_OUT = {
  newer: 'A newer version of ask-marcel-office-sync wrote it, and the file is good: update ask-marcel-office-sync.',
  damaged: 'Put an earlier version of this file back. If you have none, delete the file and leave out your senders and conversations again.',
};

// Only `leave-out` writes the list. It writes nothing else and the list goes in one step, so it needs no lock: it also works while an
// update runs, which has read the list at its start.
export const createLeftOutStore = (files: Pick<Files, 'readText' | 'writeText'>, kbRoot: string): LeftOutStore => {
  const path = `${kbRoot}/${LEFT_OUT_FILE}`;
  return {
    load: async () => {
      const text = await files.readText(path);
      if (!text.ok) {
        if (text.error.kind === 'not-found') return ok([]);
        return err({
          step: 'loadLeftOut',
          cause: text.error.kind,
          message: `${path} cannot be read (${text.error.message}). Close each program that uses this file, then try again.`,
        });
      }
      const parsed = parseLeftOut(text.value);
      if (parsed.ok) return parsed;
      const { kind, message } = parsed.error;
      return err({ step: 'loadLeftOut', cause: kind, message: `${path} cannot be used (${message}). ${WAY_OUT[kind]}` });
    },
    save: async (entries) => {
      const written = await files.writeText(path, serializeLeftOut(entries));
      return written.ok ? ok(undefined) : err({ step: 'saveLeftOut', cause: written.error.kind, message: `${path} will not write: ${written.error.message}` });
    },
  };
};

// What the report of a run says of a list that it could not use.
export const LIST_UNREAD: ReportEntry = {
  path: LEFT_OUT_FILE,
  reason: 'the list of what you left out cannot be read, so new mail was copied with its text. ask-marcel-office-sync leave-out says what to do',
};

// The list for one run. One that cannot be read never stops the mail: the run says it, and goes on.
export const leftOutRule = async (store: Pick<LeftOutStore, 'load'>, logger: Logger): Promise<LeftOutRule> => {
  const entries = await store.load();
  if (entries.ok) return { entries: entries.value, isKnown: true };
  logger.warn('left-out.unread', { cause: entries.error.cause });
  return LEFT_OUT_UNKNOWN;
};
