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

/** Apart from the shapes people type them in: brackets, dashes and spaces around digits. */
const phoneLike = /^\+?[\d\s()-]+$/

/**
 * The forms a search word may take in a stored search key: as typed, and, when it looks like a phone number, as
 * bare digits. Both are needed: "24-7" is also part of a name. A leading "@" is not stored with Telegram names.
 */
export function searchForms(word: string) {
  const typed = word.replace(/^@/, '')
  if (!typed) return []
  const digits = phoneLike.test(typed) ? typed.replace(/[^\d+]/g, '') : ''
  return digits && digits !== typed ? [typed, digits] : [typed]
}

export const emailPattern = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/
export const isEmail = (value: string) => emailPattern.test(value)

/**
 * An address that may stand in a header of an outgoing email: ASCII, with no space, comma, bracket or line break
 * that could add an address or a header of its own.
 */
export const sendableEmail = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+$/

/**
 * At least five digits; letters are allowed for extensions ("доб. 12"). A spreadsheet's "3,80671E+11" has lost
 * the number's last digits and is not one.
 */
export const isPhone = (value: string) => !/\d[.,]?\d*e\+\d/i.test(value) && value.replace(/\D/g, '').length >= 5

export const isTelegram = (value: string) => /^\S{2,100}$/.test(value)
