/**
 * /reset-password opened without a token (an old bookmark, a truncated link, a crawler).
 *
 * The card used to call router.push while rendering. The page is rendered on the server
 * first, where the router reaches for window.location and throws "location is not defined",
 * logged as an uncaughtException on every such visit. The browser then rendered it again
 * and the redirect happened there, so users saw nothing wrong.
 *
 * renderToStaticMarkup is the server render: effects never run in it. These tests prove the
 * server render no longer navigates, and the redirect lives in an effect that does.
 */
import { jsx } from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import * as React from 'react'

// Jest compiles JSX in classic mode (React.createElement); the card relies on the automatic
// runtime and has no React import, so provide it the way the runtime would.
;(globalThis as unknown as { React: typeof React }).React = React

const navigations: string[] = []
const serverRouter = {
  // What the real App Router does when called during a server render.
  push: (href: string) => {
    navigations.push(`push:${href}`)
    throw new ReferenceError('location is not defined')
  },
  replace: (href: string) => {
    navigations.push(`replace:${href}`)
    throw new ReferenceError('location is not defined')
  },
}
let query = ''
jest.mock('next/navigation', () => ({
  useRouter: () => serverRouter,
  useSearchParams: () => new URLSearchParams(query),
}))

jest.mock('next/link', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  return {
    __esModule: true,
    default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) =>
      j('a', { href, ...rest, children }),
  }
})

import { ResetPasswordCard } from '@/components/auth/reset-password-card'
import { readFileSync } from 'fs'
import { join } from 'path'

function render(search: string): string {
  query = search
  return renderToStaticMarkup(jsx(ResetPasswordCard, {}))
}

beforeEach(() => {
  navigations.length = 0
})

describe('server render without a usable token', () => {
  it.each(['', 'token=', 'foo=1'])('"?%s" renders without throwing and without navigating', (search) => {
    expect(() => render(search)).not.toThrow()
    expect(navigations).toEqual([])
  })

  it.each(['', 'token='])('"?%s" shows a loading spinner, not the password form', (search) => {
    const html = render(search)

    expect(html).toContain('animate-spin')
    expect(html).not.toContain('type="password"')
    expect(html).not.toContain('Update password')
  })
})

describe('the redirect still happens, in the browser', () => {
  const source = readFileSync(join(process.cwd(), 'components/auth/reset-password-card.tsx'), 'utf8')

  it('is issued from an effect, to the expired notice', () => {
    expect(source).toMatch(/useEffect\(\(\) => \{\s*if \(!token\) router\.replace\("\/forgot-password\?expired=true"\)/)
  })

  it('replaces the bad link in history so Back does not bounce the user forward again', () => {
    expect(source).not.toContain('router.push("/forgot-password')
  })
})

describe('with a token', () => {
  it('shows the password form exactly as before, and does not navigate', () => {
    const html = render(`token=${'a'.repeat(64)}`)

    expect(navigations).toEqual([])
    expect(html.match(/type="password"/g)).toHaveLength(2)
    expect(html).toContain('id="rp-password"')
    expect(html).toContain('id="rp-confirm"')
    expect(html).toContain('Update password')
    expect(html).toContain('href="/login"')
    expect(html).not.toContain('animate-spin')
  })
})
