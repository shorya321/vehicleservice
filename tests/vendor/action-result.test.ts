/**
 * runVendorAction (vendor audit 2026-12-04, #11): messages meant for the vendor must come
 * back as a value, because production replaces any thrown message with a generic one.
 */

import { redirect } from 'next/navigation'
import { VendorActionError, isActionFailure, runVendorAction } from '@/lib/vendor/action-result'

// jest.config restores spies before each test, so the spy is made per test.
let errorSpy: jest.SpyInstance
beforeEach(() => {
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('runVendorAction', () => {
  it('returns the body result unchanged', async () => {
    await expect(runVendorAction('x', 'fallback', async () => ({ success: true as const }))).resolves.toEqual({ success: true })
  })

  it('returns a vendor message as { error } without logging it as a crash', async () => {
    const result = await runVendorAction('x', 'fallback', async () => {
      throw new VendorActionError('This booking is no longer open.')
    })
    expect(result).toEqual({ error: 'This booking is no longer open.' })
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('hides an unexpected error behind the fallback and logs it on the server', async () => {
    const result = await runVendorAction('mark unavailable', 'Could not save. Please try again.', async () => {
      throw new Error('connection to 10.0.0.5 refused: password authentication failed')
    })
    expect(result).toEqual({ error: 'Could not save. Please try again.' })
    expect(JSON.stringify(result)).not.toMatch(/10\.0\.0\.5|password/)
    expect(errorSpy).toHaveBeenCalledWith('[vendor] mark unavailable failed:', expect.any(Error))
  })

  it('treats a thrown non-Error as unexpected', async () => {
    await expect(runVendorAction('x', 'fallback', async () => { throw 'boom' })).resolves.toEqual({ error: 'fallback' })
  })

  it('lets Next.js redirects propagate', async () => {
    await expect(runVendorAction('x', 'fallback', async () => redirect('/vendor/login'))).rejects.toThrow()
  })
})

describe('VendorActionError', () => {
  it('is an Error and keeps its message', () => {
    const error = new VendorActionError('Choose another driver.')
    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(VendorActionError)
    expect(error.message).toBe('Choose another driver.')
  })
})

describe('isActionFailure', () => {
  it.each([
    [{ error: 'x' }, true],
    [{ success: true }, false],
    [{ success: true, warning: 'w' }, false],
    [null, false],
    [undefined, false],
    [{ error: 42 }, false],
  ])('%p -> %p', (value, expected) => {
    expect(isActionFailure(value)).toBe(expected)
  })
})
