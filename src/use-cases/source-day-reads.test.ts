import { describe, expect, it } from 'bun:test';
import { pickerView } from '../composition/picker-view.ts';
import { err, ok } from '../domain/result.ts';
import type { Result } from '../domain/result.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import type { StepError } from './ports/step-error.ts';
import { createSourceSeconds } from './source-seconds.ts';
import type { SourceRun } from './sync-site.ts';

const board = (dayReads?: SourceRun['dayReads']): Result<SourceRun, StepError> =>
  ok({
    ...{ id: 'p', kind: 'plan', source: 'Offsite', dayReads },
    summary: { converted: 0, moved: 0, archived: 0, skipped: 0, failed: 0, queued: 0 },
    notes: { skipped: [], failed: [], givenUp: [], archived: [] },
  });

describe('the cards that a run read for the day', () => {
  it('are one line of numbers for all plans, after the seconds, and a second run does not count them again', async () => {
    const prompt = createPromptFake();
    const seconds = createSourceSeconds({ now: () => 0, prompt, view: pickerView });
    const answers = [board({ read: 40, untold: 1 }), board(), err({ step: 'listTasks', cause: 'transient', message: 'busy' }), board({ read: 2, untold: 2 })];
    for (const answer of answers) await seconds.timed('plan', async () => answer)({});
    seconds.show();

    expect(prompt.shown.slice(4)).toEqual(['cards: 42 read again for the day, 3 with a change that the card did not show']);
    await seconds.timed('plan', async () => board({ read: 1, untold: 0 }))({});
    seconds.show();
    expect(prompt.shown.at(-1)).toBe('cards: 1 read again for the day, 0 with a change that the card did not show');
  });

  it('give no line when there are none', async () => {
    const prompt = createPromptFake();
    const seconds = createSourceSeconds({ now: () => 0, prompt, view: pickerView });
    await seconds.timed('plan', async () => board())({});
    seconds.show();
    expect(prompt.shown).toEqual(['seconds: 0.0 plan Offsite']);
  });
});
