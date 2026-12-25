// URL parameters are user input. Plain checks instead of Zod, which would end up in the first-screen bundle.
export const textParam = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

export const idParam = (value: unknown) =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : undefined
