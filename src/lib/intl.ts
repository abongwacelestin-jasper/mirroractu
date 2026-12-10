/**
 * Number formatters, made once and reused. Building an Intl.NumberFormat is far slower than using
 * one, and the rates, markets and counters format many numbers on every render.
 */
const formats = new Map<string, Intl.NumberFormat>()

export function numberFormat(locale: string, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  let format = formats.get(key)
  if (!format) formats.set(key, (format = new Intl.NumberFormat(locale, options)))
  return format
}
