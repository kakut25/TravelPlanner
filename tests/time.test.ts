import { describe, it, expect } from 'vitest'
import { secsToClock, secsToDuration } from '../src/utils/time'

describe('secsToClock', () => {
  it('formats seconds-from-midnight as H:MM', () => {
    expect(secsToClock(52980)).toBe('14:43') // 14*3600+43*60
  })
  it('wraps values over 86400 (after-midnight service)', () => {
    expect(secsToClock(90000)).toBe('1:00') // 25:00 -> 1:00
  })
  it('handles negative (previous service day)', () => {
    expect(secsToClock(-3600)).toBe('23:00')
  })
})

describe('secsToDuration', () => {
  it('formats a duration as "Nh Mm"', () => {
    expect(secsToDuration(5400)).toBe('1時間30分')
  })
  it('omits hours under an hour', () => {
    expect(secsToDuration(720)).toBe('12分')
  })
})
