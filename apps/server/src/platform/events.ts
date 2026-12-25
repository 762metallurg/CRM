// Tells open browsers that something changed. In memory: one process serves everything. With a second one this
// becomes PostgreSQL LISTEN/NOTIFY.
export interface LiveEvent {
  type: 'conversation'
  id: string
}

export function createEvents() {
  const listeners = new Map<string, Set<(event: LiveEvent) => void>>()
  return {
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
