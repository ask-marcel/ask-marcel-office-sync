import type { LeaveOutWord } from '../domain/leave-out-word.ts';
import { renderLeaveOut } from '../presenter/render-leave-out.ts';
import { createLeaveOutMail } from '../use-cases/leave-out-mail.ts';
import { createLeftOutStore } from '../use-cases/left-out-store.ts';
import type { Clock } from '../use-cases/ports/clock.ts';
import type { Files } from '../use-cases/ports/files.ts';
import { EXIT_BAD_OPTIONS, EXIT_DONE, EXIT_STOPPED } from './exit-code.ts';

export type LeaveOutWith = { readonly files: Pick<Files, 'readText' | 'writeText'>; readonly clock: Clock; readonly kbRoot: string; readonly timezone: string };

type Asked = { readonly leaveOut?: LeaveOutWord; readonly undo?: boolean };

// `ask-marcel-office-sync leave-out`: what it says, and the exit code. It needs no sign-in and no reader.
export const runLeaveOut = async (deps: LeaveOutWith, { leaveOut, undo = false }: Asked): Promise<{ readonly text: string; readonly code: number }> => {
  const done = await createLeaveOutMail({ ...deps, store: createLeftOutStore(deps.files, deps.kbRoot) })({ word: leaveOut, undo });
  if (done.ok) return { text: renderLeaveOut(done.value), code: EXIT_DONE };
  return { text: done.error.message, code: done.error.kind === 'refused' ? EXIT_BAD_OPTIONS : EXIT_STOPPED };
};
