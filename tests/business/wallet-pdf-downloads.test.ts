/**
 * The wallet's PDF download buttons: which months are offered, and what gets saved.
 */

import { toast } from 'sonner'
import { statementMonths } from '@/lib/business/wallet/statement-months'
import { downloadPdf } from '@/app/business/(portal)/wallet/lib/download-pdf'

jest.mock('sonner', () => ({ toast: { error: jest.fn() } }))

describe('months offered for a statement', () => {
  const values = (first: string | null, today: string) => statementMonths(first, today).map((m) => m.value)

  it('runs from this month back to the first transaction, across a year end', () => {
    expect(values('2026-11-20T08:00:00Z', '2027-02-03')).toEqual(['2027/2', '2027/1', '2026/12', '2026/11'])
  })

  it('files the first transaction under its Dubai month', () => {
    expect(values('2026-06-30T19:59:59Z', '2026-07-05')).toEqual(['2026/7', '2026/6'])
    expect(values('2026-06-30T20:00:00Z', '2026-07-05')).toEqual(['2026/7'])
  })

  it('names months in words, and says the current one is not finished', () => {
    expect(statementMonths('2026-11-20T08:00:00Z', '2026-12-15').map((m) => m.label)).toEqual([
      'December 2026 (so far)',
      'November 2026',
    ])
  })

  it('offers nothing before the first transaction', () => {
    expect(values(null, '2026-12-15')).toEqual([])
  })
})

describe('saving the PDF', () => {
  const originalFetch = global.fetch
  const link = { href: '', download: '', click: jest.fn(), remove: jest.fn() }
  const respond = (response: Response | Error) => {
    global.fetch = jest.fn(async () => {
      if (response instanceof Error) throw response
      return response
    }) as unknown as typeof fetch
  }

  beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(console, 'error').mockImplementation(() => {})
    Object.assign(globalThis, { document: { createElement: () => link, body: { appendChild: jest.fn() } } })
    URL.createObjectURL = jest.fn(() => 'blob:x')
    URL.revokeObjectURL = jest.fn()
  })

  afterEach(() => {
    global.fetch = originalFetch
    delete (globalThis as { document?: unknown }).document
    jest.restoreAllMocks()
  })

  it('saves it under the name the server gave', async () => {
    respond(
      new Response('%PDF', {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="statement-2026-10.pdf"',
        },
      })
    )
    expect(await downloadPdf('/x')).toBe(true)
    expect(link.download).toBe('statement-2026-10.pdf')
    expect(link.click).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each([
    ['the server reports an error', () => new Response('{"error":"Transaction not found"}', { status: 404 })],
    ['the server times out with a web page', () => new Response('<html>', { status: 504 })],
    ['a login page comes back instead', () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })],
    ['the connection drops', () => new TypeError('Failed to fetch')],
  ])('saves nothing and says so when %s', async (_name, response) => {
    respond(response())
    expect(await downloadPdf('/x')).toBe(false)
    expect(link.click).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })
})
