import { parseJson } from './utilities/parse-json.ts';

// The copies under the archive that no run has named to its end yet, one line each, written before the note is written over.
// The first run that ends names them, and then the list goes.
export const UNNAMED_COPIES_FILE = '.unnamed-copies.jsonl';

// Why the copy was made. `changed`: the note was not as the record of its text says. `unknown`: no record says it. `again`: a
// repair wrote the note again.
const CAUSES = ['changed', 'unknown', 'again'] as const;
export type CopyCause = (typeof CAUSES)[number];

// The note that was copied, and the code of its text then.
export type CopiedNote = { readonly note: string; readonly code: string };

// `copy` and `of.note` start in the folder of the knowledge base. `of` is left out for a copy that is the old note itself, moved.
export type UnnamedCopy = { readonly copy: string; readonly cause: CopyCause; readonly of?: CopiedNote };

export const unnamedCopyLine = ({ copy, cause, of }: UnnamedCopy): string => `${JSON.stringify({ copy, cause, ...of })}\n`;

const copyIn = (line: string): ReadonlyArray<UnnamedCopy> => {
  const parsed = parseJson(line);
  const { copy, cause, note, code }: Partial<Record<string, unknown>> = parsed.ok && typeof parsed.value === 'object' ? { ...parsed.value } : {};
  const known = CAUSES.find((one) => one === cause);
  if (typeof copy !== 'string' || known === undefined) return [];
  return [{ copy, cause: known, ...(typeof note === 'string' && typeof code === 'string' ? { of: { note, code } } : {}) }];
};

// Each copy one time, for the cause that was written down last. A line that a stopped run did not finish is left out.
export const parseUnnamedCopies = (raw: string): ReadonlyArray<UnnamedCopy> => {
  const byCopy = new Map(
    raw
      .split('\n')
      .flatMap(copyIn)
      .map((one) => [one.copy, one])
  );
  return [...byCopy.values()];
};
