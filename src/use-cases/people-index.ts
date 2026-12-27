import type { Result } from '../domain/result.ts';
import { ok } from '../domain/result.ts';
import type { Files, FilesError } from './ports/files.ts';

// Draws the file of the people again from the one before, and writes it only when it says something else.
export const redrawPeople = async (files: Pick<Files, 'readText' | 'writeText'>, path: string, draw: (written: string) => string): Promise<Result<void, FilesError>> => {
  const earlier = await files.readText(path);
  // Written over, it would lose the people of a chat that Teams does not list any more.
  if (!earlier.ok && earlier.error.kind !== 'not-found') return earlier;
  const written = earlier.ok ? earlier.value : '';
  const text = draw(written);
  return text === written ? ok(undefined) : files.writeText(path, text);
};
