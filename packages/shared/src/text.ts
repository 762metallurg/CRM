/** Makes names comparable: case, composed characters and the apostrophes Ukrainian text mixes freely. */
export function normalizeText(value: string) {
  return value
    .normalize('NFC')
    .toLocaleLowerCase('uk')
    .replace(/[’ʼ‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** E.164 where the country can be told; Ukrainian local numbers are assumed to be +380. */
export function normalizePhone(value: string) {
  const digits = value.replace(/\D/g, '')
  if (!digits) return ''
  if (value.trim().startsWith('+')) return `+${digits}`
  if (digits.length === 10 && digits.startsWith('0')) return `+38${digits}`
  if (digits.length === 12 && digits.startsWith('380')) return `+${digits}`
  return digits
}

export const normalizeEmail = (value: string) => value.trim().toLowerCase()
