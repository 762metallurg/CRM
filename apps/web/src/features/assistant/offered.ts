import { useQuery } from '@tanstack/react-query'

/** Whether there is a model to ask. Until the server says so, nothing about the assistant is shown. */
export function useAssistantOffered() {
  const { data } = useQuery({
    queryKey: ['assistant-offered'],
    queryFn: async () => {
      const response = await fetch('/api/assistant')
      if (!response.ok) throw new Error(String(response.status))
      return ((await response.json()) as { enabled: boolean }).enabled
    },
    staleTime: Number.POSITIVE_INFINITY,
  })
  return data ?? false
}
