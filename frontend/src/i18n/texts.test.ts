import { expect, test } from 'vitest'
import de from './de.json'
import en from './en.json'

const sources = import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

function keysOf(texts: object, prefix = ''): string[] {
  return Object.entries(texts).flatMap(([key, value]) => (typeof value === 'string' ? [prefix + key] : keysOf(value as object, `${prefix}${key}.`)))
}

/** English has more plural forms. */
const names = (texts: object) => [...new Set(keysOf(texts).map((key) => key.replace(/(_ordinal)?_(one|two|few|other)$/, '')))].sort()

test('both languages have the same texts', () => {
  expect(names(en)).toEqual(names(de))
})

test('every text that is asked for exists', () => {
  const known = new Set(names(de))
  const sections = Object.keys(de).join('|')
  const missing = Object.entries(sources)
    .filter(([file]) => !file.includes('.test.'))
    .flatMap(([file, code]) => [...code.matchAll(new RegExp(`'((?:${sections})\\.[A-Za-z0-9_.]*[A-Za-z0-9_])'`, 'g'))]
      .filter(([, key]) => !known.has(key))
      .map(([, key]) => `${file}: ${key}`))
  expect(missing).toEqual([])
})
