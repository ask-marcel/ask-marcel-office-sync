// The lines of a stream, each as soon as it is whole. What stands after the last line break is no line: its writer was stopped.
export const linesOf = async function* (stream: ReadableStream<Uint8Array>): AsyncGenerator<string, void, undefined> {
  const decoder = new TextDecoder();
  let parts: string[] = [];
  for await (const bytes of stream) {
    const pieces = decoder.decode(bytes, { stream: true }).split('\n');
    for (const piece of pieces.slice(0, -1)) {
      yield [...parts, piece].join('');
      parts = [];
    }
    parts.push(pieces.at(-1) ?? '');
  }
};

// Gives what was written to the program at the other end now, without a wait for it.
export const flushed = async (sink: Pick<Bun.FileSink, 'flush'>): Promise<void> => {
  await sink.flush();
};
