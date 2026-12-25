import { useEffect } from 'react'
import { queryClient, trpc } from './trpc.ts'

/** The server says only that something changed: ask again for what is on screen. */
function refresh() {
  void queryClient.invalidateQueries(trpc.conversations.pathFilter())
  void queryClient.invalidateQueries(trpc.timeline.pathFilter())
  // Settings shows when an account last received a message, and whether it still works.
  void queryClient.invalidateQueries(trpc.integrations.pathFilter())
}

/** One stream of server events for the signed-in app. */
export function useLiveUpdates() {
  useEffect(() => {
    let source: EventSource
    let timer: ReturnType<typeof setTimeout>
    let delay = 1000
    function connect() {
      source = new EventSource('/events')
      // Whatever happened before the stream opened, or while it was down, was never announced.
      source.onopen = () => {
        delay = 1000
        refresh()
      }
      source.onmessage = refresh
      source.onerror = () => {
        // The browser retries a dropped connection itself, but gives up on an error answer.
        if (source.readyState !== EventSource.CLOSED) return
        timer = setTimeout(connect, delay)
        delay = Math.min(delay * 2, 60_000)
      }
    }
    // A sleeping laptop or phone can leave a stream that looks open and no longer is.
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    connect()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      clearTimeout(timer)
      source.close()
    }
  }, [])
}
