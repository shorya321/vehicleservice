/**
 * Admin > Vehicles shows each photo in a 64x48 box, but the image had no `sizes`,
 * so next/image fell back to "100vw" and the browser fetched the 1920px version
 * (3840px on retina) for every row.
 */
import { jsx } from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ComponentProps } from 'react'

jest.mock('@/app/admin/(shell)/vehicles/actions', () => ({
  toggleAdminVehicleAvailability: async () => ({ success: true }),
  deleteAdminVehicle: async () => ({ success: true }),
}))

import { AdminVehicleTable } from '@/app/admin/(shell)/vehicles/components/admin-vehicle-table'

type Row = ComponentProps<typeof AdminVehicleTable>['vehicles'][number]

const vehicle = (id: string, primary_image_url: string | null): Row =>
  ({
    id,
    make: 'Toyota',
    model: 'Camry',
    year: 2024,
    registration_number: `AUDIT-${id}`,
    seats: 4,
    fuel_type: 'petrol',
    is_available: true,
    primary_image_url,
    vendor: { id: 'v1', business_name: 'AUDIT Vendor', business_email: null },
  }) as unknown as Row

const render = (vehicles: Row[]): string =>
  renderToStaticMarkup(
    jsx(AdminVehicleTable, { vehicles, selectedVehicles: [], onSelectAll: () => {}, onSelectVehicle: () => {} })
  )

const PHOTO = 'https://example.supabase.co/storage/v1/object/public/vehicles/v1/photo.jpg'

describe('AdminVehicleTable thumbnail', () => {
  it('tells the browser the photo is shown 64px wide', () => {
    const imgs = [...render([vehicle('a', PHOTO)]).matchAll(/<img [^>]*>/g)].map((m) => m[0])
    expect(imgs).toHaveLength(1)
    expect(imgs[0]).toContain('sizes="64px"')
    expect(imgs[0]).not.toContain('sizes="100vw"')
  })

  it('offers 64px and 128px versions, so normal and retina screens get a small file', () => {
    const img = render([vehicle('a', PHOTO)]).match(/<img [^>]*>/)?.[0] ?? ''
    expect(img).toMatch(/&amp;w=64&amp;q=75 64w/)
    expect(img).toMatch(/&amp;w=128&amp;q=75 128w/)
  })

  it('keeps the photo filling its box with the vehicle name as alt text', () => {
    const img = render([vehicle('a', PHOTO)]).match(/<img [^>]*>/)?.[0] ?? ''
    expect(img).toContain('alt="Toyota Camry"')
    expect(img).toContain('object-cover')
  })

  it('shows the car icon and no image for a vehicle without a photo', () => {
    const html = render([vehicle('b', null)])
    expect(html).not.toContain('<img')
    expect(html).toContain('lucide-car')
  })
})
