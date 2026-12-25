import type { Currency, Locale } from '@nytka/shared/constants'

/** Amounts are stored in minor units. Whole amounts are shown without kopiykas or cents. */
export const formatMoney = (amount: number, currency: Currency, locale: Locale) =>
  new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
  }).format(amount / 100)

/** What someone typed as an amount, in minor units; null when it is not one. Accepts "48 000,50" and "48000.5". */
export function parseMoney(text: string) {
  const plain = text.replace(/\s/g, '').replace(',', '.')
  return /^\d+(\.\d{1,2})?$/.test(plain) ? Math.round(Number(plain) * 100) : null
}

/** An amount as it is typed in an editor: the language's decimal mark, and no grouping, which in English is a comma. */
export const moneyInput = (amount: number, locale: Locale) =>
  (amount / 100).toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 2 })
