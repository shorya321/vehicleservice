/**
 * The intro above the customer sign-in / create-account card. Login and
 * register render it compact: no eyebrow, a smaller title, and the summary
 * and trust line marked mobile-only because the left panel repeats them on
 * desktop. Forgot and reset render it in full, and reset points its password
 * field's aria-describedby at the summary, so the default must not change.
 */
import { jsx } from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { CustomerAuthIntro, CustomerAuthTrust } from '@/components/auth/customer-auth-intro'
import { FORM_COPY } from '@/components/auth/customer-auth-content'

const render = (el: Parameters<typeof jsx>[0], props: Record<string, unknown>): string =>
  renderToStaticMarkup(jsx(el, props))

describe('CustomerAuthIntro', () => {
  it('compact drops the eyebrow and marks the summary mobile-only', () => {
    const html = render(CustomerAuthIntro, { screen: 'register', compact: true })
    expect(html).not.toContain('cauth-eyebrow')
    expect(html).toContain('class="cauth-title cauth-title--compact"')
    expect(html).toContain('class="cauth-summary cauth-summary--mobile"')
    expect(html).toContain('Create your <em class="cauth-title-accent">account.</em>')
  })

  it('login title accents its last word in gold', () => {
    const html = render(CustomerAuthIntro, { screen: 'login', compact: true })
    expect(html).toContain('Welcome <em class="cauth-title-accent">back.</em>')
  })

  it('default render is unchanged for forgot and reset', () => {
    for (const screen of ['forgot', 'reset'] as const) {
      const html = render(CustomerAuthIntro, { screen, bodyId: 'x-hint' })
      expect(html).toContain('class="cauth-eyebrow"')
      expect(html).toContain('class="cauth-title"')
      expect(html).toContain('id="x-hint" class="cauth-summary"')
      expect(html).not.toContain('--compact')
      expect(html).not.toContain('--mobile')
      expect(html).not.toContain('cauth-title-accent')
    }
  })
})

describe('CustomerAuthTrust', () => {
  it('compact marks the trust line mobile-only', () => {
    const html = render(CustomerAuthTrust, { screen: 'login', compact: true })
    expect(html).toContain('class="cauth-trust cauth-trust--mobile"')
  })

  it('default keeps the plain trust line', () => {
    const html = render(CustomerAuthTrust, { screen: 'login' })
    expect(html).toContain('class="cauth-trust"')
  })
})

describe('FORM_COPY', () => {
  it('register title no longer echoes the left panel headline', () => {
    expect(`${FORM_COPY.register.title} ${FORM_COPY.register.titleAccent}`).toBe('Create your account.')
  })

  it('login trust makes no claim that customers cancel from the account', () => {
    expect(FORM_COPY.login.trust.join(' ')).not.toMatch(/cancel/i)
  })
})
