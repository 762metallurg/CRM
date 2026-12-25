/**
 * Runs `run` over the ids in order, `size` at a time, stopping at the first failure. `done` counts the ids
 * the server confirmed. `attempted` also holds the failed chunk, which may have been applied before the
 * answer was lost, so that is what an Undo has to cover.
 */
export async function inChunks(ids: string[], size: number, run: (chunk: string[]) => Promise<unknown>) {
  for (let at = 0; at < ids.length; at += size) {
    try {
      await run(ids.slice(at, at + size))
    } catch {
      return { ok: false, done: at, attempted: ids.slice(0, at + size) }
    }
  }
  return { ok: true, done: ids.length, attempted: ids }
}
