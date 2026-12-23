/**
 * One logger for code that runs outside a request (the engines, the listeners). Until the API
 * hands over its own logger (setLogger, in index.ts) lines go to the console; after that they
 * go through the same JSON log as everything else, at the same level.
 */
type Sink = { info: (msg: string) => void; warn: (msg: string) => void; error: (msg: string) => void }

let sink: Sink = {
  info: (m) => console.log(m),
  warn: (m) => console.warn(m),
  error: (m) => console.error(m),
}

export function setLogger(logger: Sink) {
  sink = logger
}

/** Joins its parts like console.log does, so an Error or a message can be passed as is. */
const text = (parts: unknown[]) => parts.map((p) => (p instanceof Error ? p.message : typeof p === 'string' ? p : String(p))).join(' ')

export const log = {
  info: (...parts: unknown[]) => sink.info(text(parts)),
  warn: (...parts: unknown[]) => sink.warn(text(parts)),
  error: (...parts: unknown[]) => sink.error(text(parts)),
}
