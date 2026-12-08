/**
 * Admin audit #4: route refusals must reach the admin in production.
 *
 * A message thrown from a server action is replaced in production by "An error occurred
 * in the Server Components render...". Proven in the browser: editing a route to a slug
 * another route uses showed that generic text instead of "A route with this slug already
 * exists". The actions now return `{ error }`, which production passes through unchanged.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let writeError: { code?: string; message: string } | null
let upload: { imageUrl: string | null; error: string | null }
const deletedImages: string[] = []

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.op === 'select') return { data: { image_url: null, route_slug: 'old-slug' }, error: null }
  if (writeError) return { data: null, error: writeError }
  return { data: { id: 'route-1', ...(q.payload as object) }, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
jest.mock('@/lib/storage/admin-image', () => ({
  deleteAdminImageByUrl: async (url: string) => { deletedImages.push(url) },
}))
jest.mock('@/app/admin/(shell)/routes/actions/upload', () => ({ uploadRouteImage: async () => upload }))

import {
  createRoute,
  deleteRoute,
  toggleRoutePopular,
  toggleRouteStatus,
  updateRoute,
  type RouteFormData,
} from '@/app/admin/(shell)/routes/actions'

const form = (over: Partial<RouteFormData> = {}): RouteFormData =>
  ({
    origin_location_id: 'loc-a',
    destination_location_id: 'loc-b',
    route_name: 'A to B',
    route_slug: 'a-to-b',
    imageBase64: null,
    existingImage: null,
    ...over,
  }) as RouteFormData

const slugClash = { code: '23505', message: 'duplicate key value violates unique constraint "routes_route_slug_key"' }
const pairClash = { code: '23505', message: 'duplicate key value violates unique constraint "unique_route_combination"' }

beforeEach(() => {
  calls = []
  writeError = null
  upload = { imageUrl: 'https://x/vehicles/routes/a.webp', error: null }
  deletedImages.length = 0
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

const writes = () => calls.filter((c) => c.op !== 'select')

describe('createRoute', () => {
  it('returns the new route on success', async () => {
    const result = await createRoute(form())
    expect(result).toMatchObject({ route: { id: 'route-1' } })
  })

  it('returns the duplicate slug message', async () => {
    writeError = slugClash
    await expect(createRoute(form())).resolves.toEqual({ error: 'A route with this slug already exists' })
  })

  it('returns the duplicate pair message', async () => {
    writeError = pairClash
    await expect(createRoute(form())).resolves.toEqual({ error: 'A route between these locations already exists' })
  })

  it('refuses the same origin and destination without writing', async () => {
    const result = await createRoute(form({ destination_location_id: 'loc-a' }))
    expect(result).toEqual({ error: 'Origin and destination must be different' })
    expect(writes()).toHaveLength(0)
  })

  it('returns the upload refusal and writes nothing', async () => {
    upload = { imageUrl: null, error: 'Invalid image format' }
    const result = await createRoute(form({ imageBase64: 'data:x' }))
    expect(result).toEqual({ error: 'Invalid image format' })
    expect(writes()).toHaveLength(0)
  })

  it('still removes the uploaded photo when the save is refused', async () => {
    writeError = slugClash
    await createRoute(form({ imageBase64: 'data:x' }))
    expect(deletedImages).toEqual(['https://x/vehicles/routes/a.webp'])
  })

  it('never passes other database text through', async () => {
    writeError = { code: '23514', message: 'new row violates check constraint "routes_distance_check"' }
    await expect(createRoute(form())).resolves.toEqual({ error: 'Could not create the route. Please try again.' })
  })
})

describe('updateRoute', () => {
  it('returns the route on success', async () => {
    await expect(updateRoute('route-1', form())).resolves.toMatchObject({ route: { id: 'route-1' } })
  })

  it('returns the duplicate slug message (the case proven in the browser)', async () => {
    writeError = slugClash
    await expect(updateRoute('route-1', form())).resolves.toEqual({ error: 'A route with this slug already exists' })
  })

  it('returns the duplicate pair and same-endpoint messages', async () => {
    writeError = pairClash
    await expect(updateRoute('route-1', form())).resolves.toEqual({ error: 'A route between these locations already exists' })
    writeError = null
    await expect(updateRoute('route-1', form({ destination_location_id: 'loc-a' }))).resolves.toEqual({
      error: 'Origin and destination must be different',
    })
  })

  it('never passes other database text through', async () => {
    writeError = { code: '42501', message: 'permission denied for table routes' }
    await expect(updateRoute('route-1', form())).resolves.toEqual({ error: 'Could not update the route. Please try again.' })
  })
})

describe('deleteRoute and the toggles', () => {
  it('return success', async () => {
    await expect(deleteRoute('route-1')).resolves.toEqual({ success: true })
    await expect(toggleRouteStatus('route-1', true)).resolves.toEqual({ success: true })
    await expect(toggleRoutePopular('route-1', true)).resolves.toEqual({ success: true })
  })

  it('return a plain message instead of throwing', async () => {
    writeError = { message: 'boom' }
    await expect(deleteRoute('route-1')).resolves.toEqual({ error: 'Could not delete the route. Please try again.' })
    await expect(toggleRouteStatus('route-1', true)).resolves.toEqual({ error: 'Could not change the route status. Please try again.' })
    await expect(toggleRoutePopular('route-1', true)).resolves.toEqual({ error: 'Could not change the popular setting. Please try again.' })
  })
})
