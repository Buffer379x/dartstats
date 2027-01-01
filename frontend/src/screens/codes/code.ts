/** In halves, so that it can be read aloud and typed without losing one's place. */
export const spaced = (code: string): string =>
  `${code.slice(0, code.length / 2)} ${code.slice(code.length / 2)}`

/** What somebody typed or scanned, down to the letters that count. */
export const plainCode = (text: string): string => text.toUpperCase().replace(/[^0-9A-Z]/g, '')

/** The code behind the # of a link. */
export const codeInHash = (hash: string): string => {
  try {
    return plainCode(decodeURIComponent(hash.replace(/^#/, '')))
  } catch {
    return ''
  }
}
