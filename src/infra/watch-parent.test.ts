import { expect, it } from 'bun:test';
import { watchParent } from './watch-parent.ts';

// That it ends the program of a run that was killed is tested with real programs in `body-program.test.ts`.
it('the worker that watches the run does nothing while the run is there, and has no error', async () => {
  const errors: string[] = [];
  const worker = watchParent();
  worker.addEventListener('error', ({ message }) => errors.push(message));

  // It looks each second, so it has looked one time at least.
  await Bun.sleep(1300);
  worker.terminate();

  expect(errors).toStrictEqual([]);
});
