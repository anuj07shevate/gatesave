export interface SseEvent {
  event: string | null;
  data: string;
}

/**
 * Parses a standard text/event-stream ReadableStream into structured SSE events.
 */
export async function* iterateSseEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SseEvent, void, unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent: string | null = null;
  let dataLines: string[] = [];

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const rawLine = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;

        if (line === '') {
          if (dataLines.length > 0) {
            yield { event: currentEvent, data: dataLines.join('\n') };
            currentEvent = null;
            dataLines = [];
          }
        } else if (line.startsWith('event:')) {
          currentEvent = line.slice('event:'.length).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice('data:'.length).trimStart());
        }

        newlineIndex = buffer.indexOf('\n');
      }
    }

    buffer += decoder.decode();
    if (buffer.length > 0) {
      for (const rawLine of buffer.split(/\r?\n/)) {
        if (rawLine.startsWith('event:')) {
          currentEvent = rawLine.slice('event:'.length).trim();
        } else if (rawLine.startsWith('data:')) {
          dataLines.push(rawLine.slice('data:'.length).trimStart());
        }
      }
    }
    if (dataLines.length > 0) {
      yield { event: currentEvent, data: dataLines.join('\n') };
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Helper to pull the first chunk from an async iterable before sending HTTP headers,
 * enabling clean failover-before-first-byte.
 */
export async function pullFirstChunk<T>(
  iterable: AsyncIterable<T>,
): Promise<{ first: T; rest: AsyncIterable<T> } | null> {
  const iterator = iterable[Symbol.asyncIterator]();
  const firstResult = await iterator.next();
  if (firstResult.done) {
    return null;
  }

  const rest: AsyncIterable<T> = {
    [Symbol.asyncIterator]() {
      return iterator;
    },
  };

  return { first: firstResult.value, rest };
}
