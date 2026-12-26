// Tells open browsers that something changed. In memory: one process serves everything. With a second one this
// becomes PostgreSQL LISTEN/NOTIFY.
export interface LiveEvent {
  type: 'conversation'
  id: string
}

export function createEvents() {
  const listeners = new Map<string, Set<(event: LiveEvent) => void>>()
  /** The open streams of each person, so that leaving a workspace ends them at once. */
  const streams = new Map<string, Set<() => void>>()
  const key = (workspaceId: string, userId: string) => `${workspaceId}:${userId}`
  return {
    /** `end` is called when the person leaves the workspace. Returns how to forget it. */
    hold(workspaceId: string, userId: string, end: () => void) {
      const id = key(workspaceId, userId)
      const set = streams.get(id) ?? new Set()
      streams.set(id, set.add(end))
      return () => {
        set.delete(end)
        if (set.size === 0) streams.delete(id)
      }
    },
    drop(workspaceId: string, userId: string) {
      for (const end of [...(streams.get(key(workspaceId, userId)) ?? [])]) end()
    },
    publish(workspaceId: string, event: LiveEvent) {
      for (const listener of listeners.get(workspaceId) ?? []) listener(event)
    },
    subscribe(workspaceId: string, listener: (event: LiveEvent) => void) {
      const set = listeners.get(workspaceId) ?? new Set()
      listeners.set(workspaceId, set.add(listener))
      return () => {
        set.delete(listener)
        if (set.size === 0) listeners.delete(workspaceId)
      }
    },
  }
}
export type Events = ReturnType<typeof createEvents>
