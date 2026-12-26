/** A path on this site, or nothing: an address from the URL bar must not send anyone elsewhere. */
export function localPath(value: unknown) {
  // Browsers read a backslash as a slash and drop tabs and line breaks, so "//" can hide behind either.
  return typeof value === 'string' && /^\/(?!\/)[^\\\s]*$/.test(value) ? value : undefined
}
