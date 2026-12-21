/**
 * Business portal pages fit narrow screens (audit #14).
 *
 * Each rule below was measured in a browser before the fix: the dashboard was
 * 485px wide on a 390px phone, wallet amounts ran 45px past the edge, and on a
 * tablet the bookings table lost its Status and Amount columns. Browser checks
 * at 360 to 1440px prove the result; these tests keep each rule in place.
 */

import { describe, it, expect } from '@jest/globals'
import { readFileSync } from 'fs'
import { join } from 'path'

const portal = 'app/business/(portal)'
const read = (path: string): string => readFileSync(join(process.cwd(), portal, path), 'utf8')
/** The className on the element whose opening tag contains `anchor`. */
function classNear(source: string, anchor: string): string {
  const at = source.indexOf(anchor)
  expect(at).toBeGreaterThan(-1)
  const tagStart = source.lastIndexOf('<', at)
  return source.slice(tagStart, source.indexOf('>', at)).match(/className="([^"]*)"/)?.[1] ?? ''
}
const classes = (value: string): string[] => value.split(/\s+/)

describe('dashboard', () => {
  const content = read('dashboard/components/dashboard-content.tsx')

  it.each([
    ['the page', content],
    ['the loading skeleton', read('dashboard/components/dashboard-skeletons.tsx')],
  ])('main grid of %s is one column no wider than the screen on phones', (_, source) => {
    const grid = source.match(/className="(grid [^"]*\bgap-5 lg:gap-6[^"]*lg:grid-cols-12[^"]*)"/)?.[1] ?? ''
    expect(classes(grid)).toContain('grid-cols-1')
  })

  it('header buttons move under the title when they do not fit beside it', () => {
    expect(classes(classNear(content, 'sm:justify-between gap-4'))).toContain('sm:flex-wrap')
  })
})

describe('wallet recent transactions', () => {
  it('the description side shrinks so the amount stays on screen', () => {
    const source = read('wallet/components/transaction-history.tsx')
    const left = source.match(/<div className="flex items-center justify-between">\s*<div className="([^"]*)">/)?.[1] ?? ''
    expect(classes(left)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1']))
  })
})

describe('transactions page', () => {
  it('pagination wraps instead of running off the edge', () => {
    const source = read('wallet/transactions/components/transactions-list.tsx')
    const row = source.match(/\{\/\* Pagination \*\/\}[\s\S]*?className="([^"]*)"/)?.[1] ?? ''
    expect(classes(row)).toContain('flex-wrap')
  })
})

describe('notifications', () => {
  const source = read('notifications/components/notifications-content.tsx')

  it('category tabs scroll sideways instead of being cut off', () => {
    const tabs = classNear(source, 'p-1 bg-muted/50 rounded-lg')
    expect(classes(tabs)).toEqual(expect.arrayContaining(['min-w-0', 'max-w-full', 'overflow-x-auto']))
    expect(source).toMatch(/'shrink-0 px-4 py-2 rounded-md text-sm font-medium transition-all'/)
  })

  it('header buttons wrap when there is no room', () => {
    const header = source.match(/\{\/\* Page Header \*\/\}\s*<div className="([^"]*)"/)?.[1] ?? ''
    expect(classes(header)).toContain('sm:flex-wrap')
    const actions = source.match(/<div className="(flex[^"]*items-center gap-3)">\s*<Link\s+href="\/business\/settings\/notifications"/)?.[1] ?? ''
    expect(classes(actions)).toContain('flex-wrap')
  })
})

describe('bookings', () => {
  const source = read('bookings/components/bookings-page-content.tsx')

  it('shows the full table only where it fits beside the sidebar', () => {
    expect(source).toContain('{/* Desktop Table */}\n                <div className="hidden lg:block">')
    expect(source).toContain('<div className="lg:hidden p-4 space-y-3">')
    expect(source).not.toMatch(/"hidden md:block"|"md:hidden p-4/)
  })

  it('stat cards sit two by two until four fit in a row', () => {
    const grid = classNear(source, 'sm:grid-cols-2')
    expect(classes(grid)).toContain('xl:grid-cols-4')
    expect(classes(grid)).not.toContain('lg:grid-cols-4')
  })

  it('the revenue figure never pushes its icon out of the card', () => {
    const block = source.slice(source.indexOf('Revenue\n'), source.indexOf('Excluding cancelled'))
    const before = source.slice(0, source.indexOf('Revenue\n'))
    const textSide = before.slice(before.lastIndexOf('<div className="'), before.length).match(/<div className="([^"]*)">/g)?.at(-1) ?? ''
    expect(textSide).toMatch(/min-w-0/)
    expect(block).toMatch(/className="[^"]*\btext-2xl 2xl:text-3xl\b[^"]*\bbreak-words\b/)
    expect(block).toContain("formatCurrency(totalRevenue).replace(/\\u00a0/g, ' ')")
    const icon = source.slice(source.indexOf('Excluding cancelled')).match(/className="(flex h-11 w-11[^"]*)"/)?.[1] ?? ''
    expect(classes(icon)).toContain('shrink-0')
  })
})

describe('new quotation', () => {
  it('the form buttons wrap on the smallest phones', () => {
    const source = read('quotations/new/components/new-quotation-form.tsx')
    const row = source.match(/<div className="([^"]*)">\s*<Button type="button" variant="outline" onClick=\{\(\) => router\.back\(\)\}>/)?.[1] ?? ''
    expect(classes(row)).toContain('flex-wrap')
  })
})
