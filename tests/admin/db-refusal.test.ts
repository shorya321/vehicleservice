/**
 * Admin audit #4 batch 2: a refused database write must reach the admin as a sentence,
 * never as Postgres text such as 'duplicate key value violates unique constraint
 * "zones_name_key"'. dbRefusalMessage maps the refusals a screen expects and falls back
 * to a plain message for anything else, logging the detail on the server.
 */

import { dbRefusalMessage } from '@/lib/admin/actions/db-refusal'

const known = {
  unique: { zones_name_key: 'A zone with this name already exists.' },
  check: { zone_pricing_base_price_check: 'Price cannot be negative.' },
  foreignKey: 'This zone is still in use.',
}

let logged: unknown[][]

beforeEach(() => {
  logged = []
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    logged.push(args)
  })
})

afterEach(() => jest.restoreAllMocks())

describe('dbRefusalMessage', () => {
  it('names a taken value by its unique constraint', () => {
    const error = { code: '23505', message: 'duplicate key value violates unique constraint "zones_name_key"' }
    expect(dbRefusalMessage('createZone', error, 'Could not create the zone.', known)).toBe(
      'A zone with this name already exists.'
    )
  })

  it('does not match a constraint whose name only contains a known one', () => {
    const error = { code: '23505', message: 'duplicate key value violates unique constraint "old_zones_name_key"' }
    expect(dbRefusalMessage('createZone', error, 'Could not create the zone.', known)).toBe('Could not create the zone.')
  })

  it('maps a check constraint', () => {
    const error = {
      code: '23514',
      message: 'new row for relation "zone_pricing" violates check constraint "zone_pricing_base_price_check"',
    }
    expect(dbRefusalMessage('updateZonePricing', error, 'Could not save.', known)).toBe('Price cannot be negative.')
  })

  it('maps any foreign key refusal', () => {
    const error = { code: '23503', message: 'update or delete on table "zones" violates foreign key constraint "x"' }
    expect(dbRefusalMessage('deleteZone', error, 'Could not delete.', known)).toBe('This zone is still in use.')
  })

  it('falls back for an unknown unique, check or foreign key refusal', () => {
    const fallback = 'Could not save. Please try again.'
    expect(dbRefusalMessage('x', { code: '23505', message: 'unique constraint "other_key"' }, fallback, known)).toBe(fallback)
    expect(dbRefusalMessage('x', { code: '23514', message: 'check constraint "other_check"' }, fallback, known)).toBe(fallback)
    expect(dbRefusalMessage('x', { code: '23503', message: 'foreign key' }, fallback, {})).toBe(fallback)
  })

  it('falls back for every other error, including ones without a code', () => {
    const fallback = 'Could not save. Please try again.'
    expect(dbRefusalMessage('x', { code: '22P02', message: 'invalid input syntax for type uuid' }, fallback, known)).toBe(fallback)
    expect(dbRefusalMessage('x', { message: 'fetch failed' }, fallback, known)).toBe(fallback)
    expect(dbRefusalMessage('x', new Error('storage down'), fallback, known)).toBe(fallback)
    expect(dbRefusalMessage('x', 'odd', fallback)).toBe(fallback)
  })

  it('logs the original error with the action label, every time', () => {
    const error = { code: '23505', message: 'duplicate key value violates unique constraint "zones_name_key"' }
    dbRefusalMessage('createZone', error, 'Could not create the zone.', known)
    dbRefusalMessage('updateZone', { message: 'boom' }, 'Could not update the zone.')
    expect(logged).toEqual([
      ['[admin] createZone failed:', error],
      ['[admin] updateZone failed:', { message: 'boom' }],
    ])
  })
})
