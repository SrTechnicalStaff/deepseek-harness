/**
 * Minimal SSE parser for engine transport. Shared framing for the three
 * protocols, mirroring `llm-deepseek/src/sse.ts` and `llm-openai-codex/src/wire.ts`.
 *
 * @module dsh-llm-engine/sse
 */

/** One parsed SSE event. */
export interface SseEvent {
  /** Event type, when the stream sets `event:`. */
  event?: string
  /** Concatenated `data:` lines. */
  data: string
}

/**
 * Parse a `text/event-stream` body into events, yielding as they arrive.
 * @param body - the fetch Response body stream.
 * @param onActivity - called on each chunk for idle-watchdog pulsing.
 * @returns async iterable of events.
 */
export async function* parseSse(
  body: ReadableStream<Uint8Array>,
  onActivity: () => void,
): AsyncIterable<SseEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      onActivity()
      buffer += decoder.decode(value, { stream: true })
      let index: number
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const raw = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        const lines = raw.split('\n')
        let event: string | undefined
        const dataLines: string[] = []
        for (const line of lines) {
          if (line.startsWith('event:')) event = line.slice(6).trim()
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
        }
        const data = dataLines.join('\n')
        if (data.length === 0) continue
        if (data === '[DONE]') return
        yield { ...(event === undefined ? {} : { event }), data }
      }
    }
  } finally {
    try { await reader.cancel() } catch {}
  }
}
