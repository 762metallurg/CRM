/**
 * What a new deal says about its company. Left out, the server takes the contact's company; null keeps the
 * deal without one, which is what clearing a filled field means.
 */
export function companyChoice(typed: string, edited: boolean, known?: { id: string; name: string }) {
  const name = typed.trim()
  if (known && name === known.name) return { companyId: known.id }
  if (name) return { companyName: name }
  return edited ? { companyId: null } : {}
}
