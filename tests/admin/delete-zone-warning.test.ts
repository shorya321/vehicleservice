/**
 * The zone delete dialog printed a stray "0" after the zone name for a zone
 * with no locations: `count && count > 0 && <span>` returns the number 0 when
 * count is 0, and React renders numbers as text.
 */
import { jsx } from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { DeleteZoneWarning } from '@/app/admin/(shell)/zones/components/delete-zone-warning'

const render = (locationCount: number | undefined) => renderToStaticMarkup(jsx(DeleteZoneWarning, { locationCount }))

describe('DeleteZoneWarning', () => {
  it('renders nothing at all for a zone with 0 locations', () => {
    expect(render(0)).toBe('')
  })

  it('renders nothing when the count was not loaded', () => {
    expect(render(undefined)).toBe('')
  })

  it.each([1, 3, 5400])('warns with the count when the zone has %i location(s)', (count) => {
    const html = render(count)
    expect(html).toContain(`This zone has ${count} location(s) assigned and cannot be deleted.`)
    expect(html).toContain('text-destructive')
  })
})
