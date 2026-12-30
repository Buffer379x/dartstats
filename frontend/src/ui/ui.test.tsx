import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import de from '../i18n/de.json'
import en from '../i18n/en.json'
import { fmtDate, fmtDec, fmtInt, fmtPct, NULL_DISPLAY } from './format'
import { StatTile } from './primitives'

afterEach(cleanup)

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = []
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, path))
    } else {
      keys.push(path)
    }
  }
  return keys.sort()
}

describe('i18n key parity', () => {
  it('has identical key sets in de.json and en.json', () => {
    const deKeys = flattenKeys(de)
    const enKeys = flattenKeys(en)
    expect(deKeys).toEqual(enKeys)
    expect(deKeys.length).toBeGreaterThan(100)
  })
})

describe('null display formatting', () => {
  it('renders null and undefined values as an en-dash, never 0', () => {
    expect(fmtInt(null)).toBe(NULL_DISPLAY)
    expect(fmtInt(undefined)).toBe(NULL_DISPLAY)
    expect(fmtDec(null)).toBe(NULL_DISPLAY)
    expect(fmtDec(undefined)).toBe(NULL_DISPLAY)
    expect(fmtPct(null)).toBe(NULL_DISPLAY)
    expect(fmtDate(null)).toBe(NULL_DISPLAY)
  })

  it('displays en-dash in StatTile when value is null-formatted', () => {
    render(<StatTile label="3-Dart-Average" value={fmtDec(null)} />)
    expect(screen.getByText('–')).toBeInTheDocument()
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })
})
