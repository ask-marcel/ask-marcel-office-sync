import type { Result } from '../domain/result.ts';
import type { Files, FilesError } from './ports/files.ts';

// Writes a file that must not be at its place before `ready` is done. A disk that can do both at a time does so.
export const writeThen = async (files: Files, path: string, content: string | Uint8Array, ready: Promise<void>): Promise<Result<void, FilesError>> => {
  if (files.writeAfter !== undefined) return files.writeAfter(path, content, ready);
  await ready;
  return typeof content === 'string' ? files.writeText(path, content) : files.writeBytes(path, content);
};
