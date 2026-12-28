import { planTaskMarks, showsNoChange } from '../domain/plan-state.ts';
import type { PlanState, PlannedTask, TaskRecord } from '../domain/plan-state.ts';
import { labelsOf, taskFingerprint } from '../domain/planner.ts';
import type { LabelNames, PlanTask, TaskDetails } from '../domain/planner.ts';
import { UNREAD, isGivenUp, isLeftAlone, lastAsked } from '../domain/retry-ledger.ts';
import type { Attempts, Unread } from '../domain/retry-ledger.ts';
import { isBusyKind, lastTriesLast } from '../domain/retry-policy.ts';
import type { LastTries } from './last-tries.ts';
import { tried } from './last-tries.ts';
import type { PlanReader } from './ports/plan-reader.ts';

export type PlanDetailsDeps = { readonly reader: Pick<PlanReader, 'details'>; readonly lastTries?: LastTries };

// A task with its details, or with why they could not be read. Neither is there for a task that this run did not ask for, since it is
// out of tries or nothing on its card changed: it keeps its card on the board and its note as it was.
export type DetailedRead = { readonly task: PlanTask; readonly details: TaskDetails; readonly failed?: undefined };

export type TaskRead = DetailedRead | { readonly task: PlanTask; readonly details?: undefined; readonly failed?: string };

// A task whose details were refused in three runs is asked for once a day, with one question and no wait.
export const readDetails = async (deps: PlanDetailsDeps, retry: Attempts | undefined, task: PlanTask, today: string): Promise<TaskRead> => {
  const attempt = retry?.[task.id];
  if (isLeftAlone(attempt, UNREAD, today)) return { task };
  const details = await tried(
    deps.lastTries,
    isGivenUp(attempt, UNREAD),
    async () => deps.reader.details(task.id),
    (answer) => !answer.ok && isBusyKind(answer.error.kind)
  );
  if (details === undefined) return { task };
  return details.ok ? { task, details: details.value } : { task, failed: details.error.message };
};

// The order to read the tasks in: those out of tries come last, the longest waiting first.
export const inReadOrder = (planned: ReadonlyArray<PlannedTask>, retry: Attempts | undefined): ReadonlyArray<PlannedTask> =>
  lastTriesLast(planned, ({ task }) => lastAsked(retry?.[task.id], UNREAD));

// The tasks this run asked for in vain, for the ledger.
export const unreadTasks = (reads: ReadonlyArray<TaskRead>): ReadonlyArray<Unread> =>
  reads.flatMap(({ task, failed }) => (failed === undefined ? [] : [{ id: task.id, name: task.title, reason: failed }]));

// Why a run asks for the details of a task: its card or its note needs them now (`owed`), or no run of this day has read them (`day`).
export type Due = 'owed' | 'day';

type Asked = { readonly state: PlanState; readonly labels: LabelNames | undefined; readonly day: string };

// A note in another place, or from before the ids were kept.
const isIncomplete = (record: TaskRecord, file: string): boolean => record.marks === undefined || record.file !== file;

// A card tells of a change of its details by its own version or by what it counts of them. A change of a text alone it need not tell,
// so each run asks for the details of a task that no run of this day has read. A task in the ledger is asked for as any failure is.
export const dueDetails = ({ state, labels, day }: Asked, { task, file }: PlannedTask): Due | undefined => {
  const record = state.tasks[task.id];
  if (record?.seen === undefined || isIncomplete(record, file) || state.retry?.[task.id] !== undefined) return 'owed';
  const { seen, fingerprint } = record;
  if (!showsNoChange(seen, task)) return 'owed';
  if (labels !== undefined && taskFingerprint(task, { etag: seen.details }, labelsOf(task, labels)) !== fingerprint) return 'owed';
  return seen.asked === day ? undefined : 'day';
};

// How many tasks were read for the day alone, and how many of them had another text that no card told of.
export type DayReads = { readonly read: number; readonly untold: number };

export const dayReadsOf = (state: PlanState, reads: ReadonlyArray<{ readonly due?: Due; readonly read: TaskRead }>, labels: LabelNames): DayReads => {
  const forDay = reads.flatMap(({ due, read }) => (due === 'day' && read.details !== undefined ? [read] : []));
  const untold = forDay.filter(({ task, details }) => {
    const record = state.tasks[task.id];
    return record?.seen?.details !== details.etag && record?.marks?.['content'] !== planTaskMarks(task, details, labelsOf(task, labels))['content'];
  });
  return { read: forDay.length, untold: untold.length };
};
