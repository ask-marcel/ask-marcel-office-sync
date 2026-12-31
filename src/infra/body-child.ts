// The program that `convert-body.ts` starts to convert the bodies of messages. It gets one line of JSON for each message: a command
// of the library and its parameters. It has no sign-in: each call that the command makes to Microsoft goes to the parent as a line,
// and the answer comes back as a line. Its last line for a message is what the command answered. It then waits for the next one,
// and ends when its input ends.
import { commands } from '@ask-marcel/office-read';
import { formatError } from '../domain/utilities/format-error.ts';
import { flushed, linesOf } from './lines-of.ts';
import { watchParent } from './watch-parent.ts';

type Run = (graph: unknown, params: Record<string, string>) => Promise<unknown>;

type Exchange = { readonly say: (line: string) => void; readonly next: () => Promise<string | undefined> };

const failed = (message: string): unknown => ({ ok: false, error: { type: 'api_error', message } });

// The graph of the library, with each method that the graph of the parent has.
const graphOver = ({ say, next }: Exchange, methods: ReadonlyArray<string>): unknown =>
  Object.fromEntries(
    methods.map((method) => [
      method,
      async (...args: ReadonlyArray<unknown>): Promise<unknown> => {
        say(JSON.stringify({ ask: method, args }));
        const answer = await next();
        return answer === undefined ? failed('the run ended') : (JSON.parse(answer) as unknown);
      },
    ])
  );

type Request = { readonly command: string; readonly params: Record<string, string>; readonly methods: ReadonlyArray<string> };

const convert = async (line: string, exchange: Exchange, registry: Readonly<Partial<Record<string, { readonly execute: Run }>>>): Promise<unknown> => {
  try {
    const { command, params, methods } = JSON.parse(line) as Request;
    const known = registry[command];
    return known === undefined ? failed(`the library has no ${command}`) : await known.execute(graphOver(exchange, methods), params);
  } catch (error) {
    return failed(formatError(error));
  }
};

type Registry = Readonly<Partial<Record<string, { readonly execute: Run }>>>;

export const answerBodies = async (exchange: Exchange, registry = commands as Registry): Promise<void> => {
  exchange.say(JSON.stringify({ ready: true }));
  for (let line = await exchange.next(); line !== undefined; line = await exchange.next()) {
    exchange.say(JSON.stringify({ done: await convert(line, exchange, registry) }));
  }
};

// The lines of the parent, and what is said to it: one line for each, written at once.
export const exchangeOver = (input: ReadableStream<Uint8Array>, out: Pick<Bun.FileSink, 'flush'> & { readonly write: (text: string) => unknown }): Exchange => {
  const lines = linesOf(input);
  return {
    next: async () => {
      const line = await lines.next();
      return line.done === true ? undefined : line.value;
    },
    say: (line) => {
      out.write(`${line}\n`);
      void flushed(out);
    },
  };
};

// The whole program. A package that holds this tool in one file has no `body-child.ts` to start: it starts itself with a word of its own,
// and calls this (see `bodyProgram` in `convert-body.ts`).
export const runBodyChild = async (registry?: Registry): Promise<never> => {
  const watch = watchParent();
  await answerBodies(exchangeOver(Bun.stdin.stream(), Bun.stdout.writer()), registry);
  watch.terminate();
  return process.exit(0);
};

// Run only when started as the child, so a module that imports this file converts nothing.
if (import.meta.main) await runBodyChild();
